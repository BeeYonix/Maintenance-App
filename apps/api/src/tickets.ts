import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { TicketStatus } from '@prisma/client';
import { commentSchema, createTicketSchema, diagnosisSchema, etaSchema, resolveWorkflowSettings, ticketListQuerySchema, type SiteWorkflowOverrides, type WorkflowSettings } from '@maintenance/shared';
import { AccessGuard, CurrentUser, SiteAccessGuard } from './guards';
import type { Principal } from './guards';
import { PrismaService } from './prisma.service';
import { StorageService } from './storage.service';
import { NotificationService } from './notification.service';
import { assertTicketTransition } from './ticket-state';
import { MAX_TICKET_IMAGE_BYTES, validateTicketImage } from './ticket-image';

type Upload = { buffer: Buffer; size: number; mimetype: string } | undefined;
const transferSchema = z.object({ technicianId: z.string().uuid(), reason: z.string().trim().min(5).max(500) }).strict();
const detailInclude = {
  asset: { select: { id: true, name: true, status: true } },
  site: { select: { id: true, name: true, code: true } },
  raisedBy: { select: { id: true, user: { select: { id: true, name: true, email: true } } } },
  assignedTo: { select: { id: true, user: { select: { id: true, name: true, email: true, phone: true } } } },
  attachments: { orderBy: { createdAt: 'asc' as const } },
  events: { orderBy: { createdAt: 'asc' as const } },
  comments: { orderBy: { createdAt: 'asc' as const }, include: { author: { select: { id: true, user: { select: { name: true, email: true } } } } } },
};

function requireRole(user: Principal, role: Principal['role']) {
  if (user.role !== role) throw new ForbiddenException();
}

function assertSiteScope(user: Principal, siteId: string) {
  if (!user.allSites && !user.siteIds.includes(siteId)) throw new ForbiddenException();
}

@Injectable()
export class TicketsService {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly notifications: NotificationService) {}

  async create(user: Principal, input: unknown, file?: Upload) {
    requireRole(user, 'SUPERVISOR');
    const data = createTicketSchema.parse(input);
    const image = validateTicketImage(file);
    let uploadedKey: string | null = null;
    let committed = false;
    try {
      const result = await this.prisma.tenant(user.orgId, async (tx) => {
        const asset = await tx.asset.findFirst({ where: { id: data.assetId, organizationId: user.orgId }, select: { id: true, siteId: true, site: { select: { code: true } } } });
        if (!asset) throw new NotFoundException('Asset not found');
        assertSiteScope(user, asset.siteId);
        const technicianIds = [...new Set(data.technicianIds)];
        if (technicianIds.length) {
          const eligible = await tx.membership.count({ where: { id: { in: technicianIds }, organizationId: user.orgId, role: 'TECHNICIAN', active: true, OR: [{ allSites: true }, { sites: { some: { siteId: asset.siteId } } }] } });
          if (eligible !== technicianIds.length) throw new BadRequestException('Select active technicians assigned to this factory');
        }
        const [organizationSettings, siteSettings, openTicket] = await Promise.all([
          tx.organizationSettings.findUnique({ where: { organizationId: user.orgId } }),
          tx.siteSettings.findFirst({ where: { organizationId: user.orgId, siteId: asset.siteId } }),
          tx.ticket.findFirst({ where: { organizationId: user.orgId, assetId: asset.id, status: { not: 'CLOSED' } }, select: { id: true } }),
        ]);
        if (openTicket) throw new ConflictException({ code: 'OPEN_TICKET_EXISTS', message: 'This asset already has an open ticket' });
        const settings = resolveWorkflowSettings(siteSettings as SiteWorkflowOverrides | null, organizationSettings as Partial<WorkflowSettings> | null);
        if (!image) throw new BadRequestException({ code: 'PHOTO_REQUIRED', message: 'A machine photo is required to raise a breakdown ticket' });
        const id = randomUUID();
        const site = await tx.site.update({ where: { id: asset.siteId }, data: { ticketCounter: { increment: 1 } }, select: { code: true, ticketCounter: true } });
        const ticketNo = `${site.code}-${String(site.ticketCounter).padStart(4, '0')}`;
        if (image && file) {
          uploadedKey = `${user.orgId}/tickets/${id}/${randomUUID()}.${image.extension}`;
          await this.storage.upload(uploadedKey, file.buffer, image.contentType);
        }
        const now = new Date();
        const ticket = await tx.ticket.create({ data: {
          id, organizationId: user.orgId, siteId: asset.siteId, assetId: asset.id, ticketNo,
          raisedByMembershipId: user.membershipId, description: data.description, priority: data.priority, targetTechnicianIds: technicianIds,
          status: 'RAISED', acceptDeadlineAt: new Date(now.getTime() + settings.acceptTimeoutSeconds * 1000), brokenSince: now,
        } });
        await tx.asset.update({ where: { id: asset.id }, data: { status: 'BROKEN' } });
        if (uploadedKey && image && file) await tx.ticketAttachment.create({ data: {
          organizationId: user.orgId, ticketId: id, storageKey: uploadedKey, contentType: image.contentType, sizeBytes: file.size,
        } });
        await tx.ticketEvent.create({ data: {
          organizationId: user.orgId, ticketId: id, actorMembershipId: user.membershipId,
          type: 'TICKET_RAISED', toStatus: 'RAISED', details: { ticketNo, assetId: asset.id },
        } });
        return { id: ticket.id, siteId: asset.siteId };
      });
      committed = true;
      await this.notifications.ticketEvent({ organizationId: user.orgId, siteId: result.siteId, ticketId: result.id, event: 'created' });
      return this.get(user, result.id);
    } catch (error) {
      if (uploadedKey && !committed) await this.storage.remove(uploadedKey).catch(() => undefined);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException({ code: 'OPEN_TICKET_EXISTS', message: 'This asset already has an open ticket' });
      throw error;
    }
  }

  async list(user: Principal, query: unknown) {
    const input = ticketListQuerySchema.parse(query);
    return this.prisma.tenant(user.orgId, async (tx) => {
      let requestedSiteId: string | undefined;
      let fallbackSiteIds: string[] = [];
      if (!user.allSites && user.role === 'TECHNICIAN') {
        const [organizationSettings, sites] = await Promise.all([
          tx.organizationSettings.findUnique({ where: { organizationId: user.orgId }, select: { crossSiteFallback: true } }),
          tx.site.findMany({ where: { organizationId: user.orgId }, include: { settings: { select: { crossSiteFallback: true } } } }),
        ]);
        fallbackSiteIds = sites.filter((site) => (site.settings?.crossSiteFallback ?? organizationSettings?.crossSiteFallback ?? false)).map((site) => site.id).filter((id) => !user.siteIds.includes(id));
      }
      if (input.siteCode) {
        const site = await tx.site.findFirst({ where: { organizationId: user.orgId, code: input.siteCode.toUpperCase() }, select: { id: true } });
        if (!site) return { items: [], nextCursor: null };
        if (!user.allSites && !user.siteIds.includes(site.id) && !fallbackSiteIds.includes(site.id)) throw new ForbiddenException();
        requestedSiteId = site.id;
      }
      const siteScope = user.allSites ? undefined : user.role === 'TECHNICIAN' && fallbackSiteIds.length
        ? { OR: [{ siteId: { in: user.siteIds } }, { siteId: { in: fallbackSiteIds }, status: 'RAISED' as const, isEscalated: true }] }
        : { siteId: { in: user.siteIds } };
      const rows = await tx.ticket.findMany({
        where: { organizationId: user.orgId, ...(siteScope ? { AND: [siteScope, ...(requestedSiteId ? [{ siteId: requestedSiteId }] : []), ...(input.status ? [{ status: input.status }] : [])] } : { ...(requestedSiteId ? { siteId: requestedSiteId } : {}), ...(input.status ? { status: input.status } : {}) }), ...(user.role === 'TECHNICIAN' ? { OR: [{ status: { not: 'RAISED' as const } }, { targetTechnicianIds: { isEmpty: true } }, { targetTechnicianIds: { has: user.membershipId } }, { isEscalated: true }] } : {}) },
        ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
        take: input.limit + 1, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: detailInclude,
      });
      const hasMore = rows.length > input.limit;
      const items = rows.slice(0, input.limit);
      return { items, nextCursor: hasMore ? items.at(-1)?.id ?? null : null, serverTime: new Date().toISOString() };
    });
  }

  async report(user: Principal, siteCode?: string) {
    if (!['OWNER', 'ADMIN', 'SITE_MANAGER'].includes(user.role)) throw new ForbiddenException();
    return this.prisma.tenant(user.orgId, async (tx) => {
      const site = siteCode ? await tx.site.findFirst({ where: { organizationId: user.orgId, code: siteCode.toUpperCase() }, select: { id: true } }) : null;
      if (siteCode && !site) throw new NotFoundException('Factory not found');
      if (site && !user.allSites && !user.siteIds.includes(site.id)) throw new ForbiddenException();
      const tickets = await tx.ticket.findMany({ where: { organizationId: user.orgId, siteId: site ? site.id : { in: user.allSites ? undefined : user.siteIds } }, orderBy: { createdAt: 'desc' }, select: { ticketNo: true, description: true, status: true, brokenSince: true, resolvedAt: true, createdAt: true, asset: { select: { id: true, name: true } }, site: { select: { name: true } }, raisedBy: { select: { user: { select: { name: true, email: true } } } }, assignedTo: { select: { user: { select: { name: true, email: true } } } } } });
      const completed = tickets.filter((ticket) => ticket.resolvedAt);
      const machineTotals = new Map<string, { minutes: number; count: number }>();
      for (const ticket of completed) {
        const current = machineTotals.get(ticket.asset.id) ?? { minutes: 0, count: 0 };
        current.minutes += Math.max(0, (ticket.resolvedAt!.getTime() - ticket.brokenSince.getTime()) / 60000);
        current.count += 1;
        machineTotals.set(ticket.asset.id, current);
      }
      const totalDowntimeMinutes = [...machineTotals.values()].reduce((sum, machine) => sum + machine.minutes, 0);
      const averageDowntimeMinutes = completed.length ? Math.round(totalDowntimeMinutes / completed.length) : null;
      return { totalDowntimeMinutes: Math.round(totalDowntimeMinutes), averageDowntimeMinutes, completedCount: completed.length, rows: tickets.map((ticket) => {
        const machine = machineTotals.get(ticket.asset.id);
        return { ...ticket, downtimeMinutes: ticket.resolvedAt ? Math.round(Math.max(0, (ticket.resolvedAt.getTime() - ticket.brokenSince.getTime()) / 60000)) : null,
          machineTotalDowntimeMinutes: machine ? Math.round(machine.minutes) : null,
          machineAverageDowntimeMinutes: machine ? Math.round(machine.minutes / machine.count) : null };
      }) };
    });
  }

  async get(user: Principal, ticketId: string) {
    const ticket = await this.prisma.tenant(user.orgId, (tx) => tx.ticket.findFirst({ where: { id: ticketId, organizationId: user.orgId }, include: detailInclude }));
    if (!ticket) throw new NotFoundException();
    await this.assertTicketScope(user, ticket);
    if (user.role === 'TECHNICIAN' && ticket.status === 'RAISED' && !ticket.isEscalated && ticket.targetTechnicianIds.length && !ticket.targetTechnicianIds.includes(user.membershipId)) throw new ForbiddenException();
    const attachments = await Promise.all(ticket.attachments.map(async (attachment) => ({ ...attachment, url: await this.storage.readUrl(attachment.storageKey) })));
    return { ...ticket, attachments };
  }

  async photo(user: Principal, ticketId: string, attachmentId: string, response: Response) {
    const attachment = await this.prisma.tenant(user.orgId, (tx) => tx.ticketAttachment.findFirst({
      where: { id: attachmentId, ticketId, organizationId: user.orgId },
      select: { storageKey: true, contentType: true },
    }));
    if (!attachment) throw new NotFoundException();
    const image = await this.storage.download(attachment.storageKey);
    response.set({ 'Content-Type': attachment.contentType, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' });
    response.send(image.body);
  }

  async accept(user: Principal, ticketId: string) {
    requireRole(user, 'TECHNICIAN');
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: ticketId, organizationId: user.orgId }, select: { id: true, siteId: true, status: true, isEscalated: true, assignedToMembershipId: true, targetTechnicianIds: true } });
      if (!ticket) throw new NotFoundException();
      await this.assertTicketScope(user, ticket);
      assertTicketTransition(ticket.status, 'ACCEPTED');
      if (ticket.targetTechnicianIds.length && !ticket.targetTechnicianIds.includes(user.membershipId) && !ticket.isEscalated) throw new ForbiddenException('This ticket was sent to other technicians');
      const now = new Date();
      const updated = await tx.ticket.updateMany({ where: { id: ticketId, organizationId: user.orgId, status: 'RAISED', assignedToMembershipId: null }, data: { status: 'ACCEPTED', assignedToMembershipId: user.membershipId, acceptedAt: now } });
      if (updated.count !== 1) throw new ConflictException({ code: 'TICKET_ALREADY_ACCEPTED', message: 'Another technician has already accepted this ticket' });
      await tx.ticketEvent.create({ data: { organizationId: user.orgId, ticketId, actorMembershipId: user.membershipId, type: 'TICKET_ACCEPTED', fromStatus: 'RAISED', toStatus: 'ACCEPTED' } });
      return { siteId: ticket.siteId, ticket: await tx.ticket.findUniqueOrThrow({ where: { id: ticketId }, include: detailInclude }) };
    });
    await this.notifications.ticketEvent({ organizationId: user.orgId, siteId: result.siteId, ticketId, event: 'accepted' });
    return result.ticket;
  }

  async transfer(user: Principal, ticketId: string, input: unknown) {
    requireRole(user, 'TECHNICIAN');
    const { technicianId, reason } = transferSchema.parse(input);
    if (technicianId === user.membershipId) throw new BadRequestException('Select another technician');
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: ticketId, organizationId: user.orgId }, select: { siteId: true, assetId: true, status: true, assignedToMembershipId: true, etaAt: true, etaMinutes: true, diagnosis: true, brokenSince: true } });
      if (!ticket) throw new NotFoundException();
      if (ticket.assignedToMembershipId !== user.membershipId || !['ACCEPTED', 'REPAIR_IN_PROGRESS'].includes(ticket.status)) throw new ForbiddenException('Only the assigned technician can transfer an active ticket');
      const recipient = await tx.membership.findFirst({ where: { id: technicianId, organizationId: user.orgId, role: 'TECHNICIAN', active: true, OR: [{ allSites: true }, { sites: { some: { siteId: ticket.siteId } } }] }, select: { id: true, user: { select: { name: true } } } });
      if (!recipient) throw new BadRequestException('Select an active technician assigned to this factory');
      const [siteSettings, organizationSettings] = await Promise.all([
        tx.siteSettings.findFirst({ where: { organizationId: user.orgId, siteId: ticket.siteId } }),
        tx.organizationSettings.findUnique({ where: { organizationId: user.orgId } }),
      ]);
      const settings = resolveWorkflowSettings(siteSettings as SiteWorkflowOverrides | null, organizationSettings as Partial<WorkflowSettings> | null);
      const now = new Date();
      const updated = await tx.ticket.updateMany({ where: { id: ticketId, organizationId: user.orgId, status: ticket.status, assignedToMembershipId: user.membershipId }, data: {
        status: 'RAISED', assignedToMembershipId: null, targetTechnicianIds: [technicianId], acceptedAt: null,
        acceptDeadlineAt: new Date(now.getTime() + settings.acceptTimeoutSeconds * 1000),
        diagnosis: null, etaMinutes: null, etaAt: null, etaOverrunAt: null, isEscalated: false,
      } });
      if (updated.count !== 1) throw new ConflictException('Ticket changed before it could be transferred');
      await tx.asset.update({ where: { id: ticket.assetId }, data: { status: 'BROKEN' } });
      await tx.ticketEvent.create({ data: { organizationId: user.orgId, ticketId, actorMembershipId: user.membershipId, type: 'TICKET_TRANSFERRED', fromStatus: ticket.status, toStatus: 'RAISED', details: { fromTechnicianId: user.membershipId, toTechnicianId: technicianId, toTechnicianName: recipient.user.name, reason, previousEtaAt: ticket.etaAt?.toISOString() ?? null, previousEtaMinutes: ticket.etaMinutes, previousDiagnosis: ticket.diagnosis, brokenSince: ticket.brokenSince.toISOString() } } });
      return { siteId: ticket.siteId, ticket: await tx.ticket.findUniqueOrThrow({ where: { id: ticketId }, include: detailInclude }) };
    });
    await this.notifications.ticketEvent({ organizationId: user.orgId, siteId: result.siteId, ticketId, event: 'transferred' });
    return result.ticket;
  }

  async diagnose(user: Principal, ticketId: string, input: unknown) {
    requireRole(user, 'TECHNICIAN');
    const data = diagnosisSchema.parse(input);
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: ticketId, organizationId: user.orgId }, select: { id: true, siteId: true, assetId: true, status: true, isEscalated: true, assignedToMembershipId: true } });
      if (!ticket) throw new NotFoundException();
      await this.assertTicketScope(user, ticket);
      if (ticket.assignedToMembershipId !== user.membershipId) throw new ForbiddenException();
      assertTicketTransition(ticket.status, 'REPAIR_IN_PROGRESS');
      const now = new Date();
      const etaAt = new Date(now.getTime() + data.etaMinutes * 60_000);
      const updated = await tx.ticket.updateMany({ where: { id: ticketId, organizationId: user.orgId, status: 'ACCEPTED', assignedToMembershipId: user.membershipId }, data: { status: 'REPAIR_IN_PROGRESS', diagnosis: data.diagnosis, etaMinutes: data.etaMinutes, etaAt } });
      if (updated.count !== 1) throw new ConflictException({ code: 'INVALID_TICKET_TRANSITION', message: 'Ticket changed before diagnosis was saved' });
      await tx.asset.update({ where: { id: ticket.assetId }, data: { status: 'UNDER_MAINTENANCE' } });
      await tx.ticketEvent.create({ data: { organizationId: user.orgId, ticketId, actorMembershipId: user.membershipId, type: 'DIAGNOSIS_SUBMITTED', fromStatus: 'ACCEPTED', toStatus: 'REPAIR_IN_PROGRESS', details: { etaMinutes: data.etaMinutes, etaAt: etaAt.toISOString() } } });
      return { siteId: ticket.siteId, ticket: await tx.ticket.findUniqueOrThrow({ where: { id: ticketId }, include: detailInclude }) };
    });
    await this.notifications.ticketEvent({ organizationId: user.orgId, siteId: result.siteId, ticketId, event: 'eta_set' });
    return result.ticket;
  }

  async reviseEta(user: Principal, ticketId: string, input: unknown) {
    requireRole(user, 'TECHNICIAN');
    const { etaMinutes } = etaSchema.parse(input);
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: ticketId, organizationId: user.orgId }, select: { id: true, siteId: true, status: true, isEscalated: true, assignedToMembershipId: true, etaMinutes: true } });
      if (!ticket) throw new NotFoundException();
      await this.assertTicketScope(user, ticket);
      if (ticket.assignedToMembershipId !== user.membershipId) throw new ForbiddenException();
      if (ticket.status !== 'REPAIR_IN_PROGRESS') throw new ConflictException({ code: 'INVALID_TICKET_TRANSITION', message: 'ETA can only be changed during repair' });
      const etaAt = new Date(Date.now() + etaMinutes * 60_000);
      const updated = await tx.ticket.updateMany({ where: { id: ticketId, organizationId: user.orgId, status: 'REPAIR_IN_PROGRESS', assignedToMembershipId: user.membershipId }, data: { etaMinutes, etaAt, etaOverrunAt: null } });
      if (updated.count !== 1) throw new ConflictException({ code: 'INVALID_TICKET_TRANSITION', message: 'Ticket changed before ETA was updated' });
      await tx.ticketEvent.create({ data: { organizationId: user.orgId, ticketId, actorMembershipId: user.membershipId, type: 'ETA_REVISED', fromStatus: 'REPAIR_IN_PROGRESS', toStatus: 'REPAIR_IN_PROGRESS', details: { previousEtaMinutes: ticket.etaMinutes, etaMinutes, etaAt: etaAt.toISOString() } } });
      return { siteId: ticket.siteId, ticket: await tx.ticket.findUniqueOrThrow({ where: { id: ticketId }, include: detailInclude }) };
    });
    await this.notifications.ticketEvent({ organizationId: user.orgId, siteId: result.siteId, ticketId, event: 'eta_set' });
    return result.ticket;
  }

  async resolve(user: Principal, ticketId: string) {
    requireRole(user, 'TECHNICIAN');
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: ticketId, organizationId: user.orgId }, select: { id: true, siteId: true, assetId: true, status: true, isEscalated: true, assignedToMembershipId: true } });
      if (!ticket) throw new NotFoundException();
      await this.assertTicketScope(user, ticket);
      if (ticket.assignedToMembershipId !== user.membershipId) throw new ForbiddenException();
      assertTicketTransition(ticket.status, 'RESOLVED_BY_TECH');
      const now = new Date();
      const settings = await tx.siteSettings.findFirst({ where: { organizationId: user.orgId, siteId: ticket.siteId } });
      const organizationSettings = await tx.organizationSettings.findUnique({ where: { organizationId: user.orgId } });
      const effective = resolveWorkflowSettings(settings as SiteWorkflowOverrides | null, organizationSettings as Partial<WorkflowSettings> | null);
      const updated = await tx.ticket.updateMany({ where: { id: ticketId, organizationId: user.orgId, status: 'REPAIR_IN_PROGRESS', assignedToMembershipId: user.membershipId }, data: { status: 'RESOLVED_BY_TECH', resolvedAt: now, ...(effective.requireSupervisorClose ? {} : { closedAt: now }) } });
      if (updated.count !== 1) throw new ConflictException({ code: 'INVALID_TICKET_TRANSITION', message: 'Ticket changed before resolution was saved' });
      await tx.asset.update({ where: { id: ticket.assetId }, data: { status: 'RUNNING' } });
      await tx.ticketEvent.create({ data: { organizationId: user.orgId, ticketId, actorMembershipId: user.membershipId, type: 'TICKET_RESOLVED', fromStatus: 'REPAIR_IN_PROGRESS', toStatus: 'RESOLVED_BY_TECH' } });
      let status: TicketStatus = 'RESOLVED_BY_TECH';
      if (!effective.requireSupervisorClose) {
        await tx.ticket.update({ where: { id: ticketId }, data: { status: 'CLOSED' } });
        await tx.ticketEvent.create({ data: { organizationId: user.orgId, ticketId, actorMembershipId: user.membershipId, type: 'TICKET_AUTO_CLOSED', fromStatus: 'RESOLVED_BY_TECH', toStatus: 'CLOSED' } });
        status = 'CLOSED';
      }
      return { siteId: ticket.siteId, status };
    });
    await this.notifications.ticketEvent({ organizationId: user.orgId, siteId: result.siteId, ticketId, event: 'resolved' });
    return this.get(user, ticketId);
  }

  async close(user: Principal, ticketId: string) {
    requireRole(user, 'SUPERVISOR');
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: ticketId, organizationId: user.orgId }, select: { id: true, siteId: true, status: true } });
      if (!ticket) throw new NotFoundException();
      assertSiteScope(user, ticket.siteId);
      assertTicketTransition(ticket.status, 'CLOSED');
      const updated = await tx.ticket.updateMany({ where: { id: ticketId, organizationId: user.orgId, status: 'RESOLVED_BY_TECH' }, data: { status: 'CLOSED', closedAt: new Date() } });
      if (updated.count !== 1) throw new ConflictException({ code: 'INVALID_TICKET_TRANSITION', message: 'Ticket changed before closure' });
      await tx.ticketEvent.create({ data: { organizationId: user.orgId, ticketId, actorMembershipId: user.membershipId, type: 'TICKET_CLOSED', fromStatus: 'RESOLVED_BY_TECH', toStatus: 'CLOSED' } });
      return { siteId: ticket.siteId };
    });
    await this.notifications.ticketEvent({ organizationId: user.orgId, siteId: result.siteId, ticketId, event: 'closed' });
    return this.get(user, ticketId);
  }

  async reopen(user: Principal, ticketId: string) {
    requireRole(user, 'SUPERVISOR');
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: ticketId, organizationId: user.orgId }, select: { id: true, siteId: true, assetId: true, status: true } });
      if (!ticket) throw new NotFoundException();
      assertSiteScope(user, ticket.siteId);
      if (ticket.status !== 'RESOLVED_BY_TECH') throw new ConflictException({ code: 'INVALID_TICKET_TRANSITION', message: 'Only a repair awaiting supervisor verification can be reopened' });
      const [siteSettings, organizationSettings] = await Promise.all([
        tx.siteSettings.findFirst({ where: { organizationId: user.orgId, siteId: ticket.siteId } }),
        tx.organizationSettings.findUnique({ where: { organizationId: user.orgId } }),
      ]);
      const settings = resolveWorkflowSettings(siteSettings as SiteWorkflowOverrides | null, organizationSettings as Partial<WorkflowSettings> | null);
      const now = new Date();
      const updated = await tx.ticket.updateMany({ where: { id: ticketId, organizationId: user.orgId, status: 'RESOLVED_BY_TECH' }, data: {
        status: 'RAISED', assignedToMembershipId: null, acceptedAt: null, diagnosis: null, etaMinutes: null, etaAt: null,
        etaOverrunAt: null, resolvedAt: null, closedAt: null, isEscalated: false,
        acceptDeadlineAt: new Date(now.getTime() + settings.acceptTimeoutSeconds * 1000),
      } });
      if (updated.count !== 1) throw new ConflictException({ code: 'INVALID_TICKET_TRANSITION', message: 'Ticket changed before it was reopened' });
      await tx.asset.update({ where: { id: ticket.assetId }, data: { status: 'BROKEN' } });
      await tx.ticketEvent.create({ data: { organizationId: user.orgId, ticketId, actorMembershipId: user.membershipId, type: 'TICKET_REOPENED', fromStatus: 'RESOLVED_BY_TECH', toStatus: 'RAISED' } });
      return { siteId: ticket.siteId };
    });
    await this.notifications.ticketEvent({ organizationId: user.orgId, siteId: result.siteId, ticketId, event: 'reopened' });
    return this.get(user, ticketId);
  }

  async comment(user: Principal, ticketId: string, input: unknown) {
    const { body } = commentSchema.parse(input);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: ticketId, organizationId: user.orgId }, select: { id: true, siteId: true, status: true, isEscalated: true, assignedToMembershipId: true } });
      if (!ticket) throw new NotFoundException();
      await this.assertTicketScope(user, ticket);
      const comment = await tx.ticketComment.create({ data: { organizationId: user.orgId, ticketId, authorMembershipId: user.membershipId, body } });
      await tx.ticketEvent.create({ data: { organizationId: user.orgId, ticketId, actorMembershipId: user.membershipId, type: 'COMMENT_ADDED', details: { commentId: comment.id } } });
      return comment;
    });
  }

  private async assertTicketScope(user: Principal, ticket: { siteId: string; status: TicketStatus; isEscalated: boolean; assignedToMembershipId: string | null }) {
    if (user.allSites || user.siteIds.includes(ticket.siteId)) return;
    if (user.role === 'TECHNICIAN' && ticket.assignedToMembershipId === user.membershipId) return;
    if (user.role === 'TECHNICIAN' && ticket.status === 'RAISED' && ticket.isEscalated) {
      const fallback = await this.prisma.tenant(user.orgId, async (tx) => {
        const [site, organization] = await Promise.all([
          tx.siteSettings.findFirst({ where: { organizationId: user.orgId, siteId: ticket.siteId }, select: { crossSiteFallback: true } }),
          tx.organizationSettings.findUnique({ where: { organizationId: user.orgId }, select: { crossSiteFallback: true } }),
        ]);
        return site?.crossSiteFallback ?? organization?.crossSiteFallback ?? false;
      });
      if (fallback) return;
    }
    throw new ForbiddenException();
  }
}

@Controller('tickets')
@UseGuards(AccessGuard, SiteAccessGuard)
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}
  @Post() @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_TICKET_IMAGE_BYTES } })) create(@CurrentUser() user: Principal, @Body() body: unknown, @UploadedFile() photo?: Upload) { return this.tickets.create(user, body, photo); }
  @Get() list(@CurrentUser() user: Principal, @Query() query: unknown) { return this.tickets.list(user, query); }
  @Get('report') report(@CurrentUser() user: Principal, @Query('siteCode') siteCode?: string) { return this.tickets.report(user, siteCode); }
  @Get(':ticketId') get(@CurrentUser() user: Principal, @Param('ticketId') id: string) { return this.tickets.get(user, id); }
  @Get(':ticketId/photo/:attachmentId') photo(@CurrentUser() user: Principal, @Param('ticketId') id: string, @Param('attachmentId') attachmentId: string, @Res() response: Response) { return this.tickets.photo(user, id, attachmentId, response); }
  @Post(':ticketId/accept') accept(@CurrentUser() user: Principal, @Param('ticketId') id: string) { return this.tickets.accept(user, id); }
  @Post(':ticketId/transfer') transfer(@CurrentUser() user: Principal, @Param('ticketId') id: string, @Body() body: unknown) { return this.tickets.transfer(user, id, body); }
  @Post(':ticketId/diagnosis') diagnose(@CurrentUser() user: Principal, @Param('ticketId') id: string, @Body() body: unknown) { return this.tickets.diagnose(user, id, body); }
  @Patch(':ticketId/eta') reviseEta(@CurrentUser() user: Principal, @Param('ticketId') id: string, @Body() body: unknown) { return this.tickets.reviseEta(user, id, body); }
  @Post(':ticketId/resolve') resolve(@CurrentUser() user: Principal, @Param('ticketId') id: string) { return this.tickets.resolve(user, id); }
  @Post(':ticketId/close') close(@CurrentUser() user: Principal, @Param('ticketId') id: string) { return this.tickets.close(user, id); }
  @Post(':ticketId/reopen') reopen(@CurrentUser() user: Principal, @Param('ticketId') id: string) { return this.tickets.reopen(user, id); }
  @Post(':ticketId/comments') comment(@CurrentUser() user: Principal, @Param('ticketId') id: string, @Body() body: unknown) { return this.tickets.comment(user, id, body); }
}
