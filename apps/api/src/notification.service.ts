import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Role } from '@prisma/client';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { cert, initializeApp } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { PrismaService } from './prisma.service';
import { EmailService } from './email.service';
import { NotificationsGateway } from './notifications.gateway';
import { shouldSendPush } from './notification-rules';
import { TicketQueueService } from './ticket-queue.service';
import type { Principal } from './guards';

export type TicketNotice = {
  organizationId: string;
  siteId: string;
  ticketId: string;
  event: 'created' | 'reopened' | 'transferred' | 'accepted' | 'eta_set' | 'eta_revised' | 'resolved' | 'closed' | 'escalated' | 'eta_overrun' | 'supervisor_handoff';
};

const preferenceSchema = z.object({
  siteId: z.string().uuid().optional(),
  pushEvents: z.record(z.string(), z.boolean()).default({}),
  quietHoursStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  quietHoursEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  timeZone: z.string().min(1).default('UTC'),
}).strict().refine((v) => Boolean(v.quietHoursStart) === Boolean(v.quietHoursEnd), { message: 'Quiet-hours start and end must be set together' });
const deviceSchema = z.object({ expoPushToken: z.string().min(10).max(4096), platform: z.enum(['ios', 'android']) }).strict();
const listSchema = z.object({ siteId: z.string().uuid().optional(), cursor: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).strict();

type Target = { id: string; role: string; name: string | null; email: string; assignedSiteIds: string[]; allSites: boolean };
type NoticeText = { event: string; title: string; body: string; priority: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL'; pushRoles: string[] };
type PushReceiptRef = { id: string; token: string };
type ExpoPushMessage = { to: string; title: string; body: string; sound: 'default'; priority: 'default' | 'high'; channelId: string; data: Record<string, string> };
type ExpoTicket = { status: 'ok'; id: string } | { status: 'error'; message: string; details?: { error?: string } };
type ExpoReceipt = { status: 'ok' } | { status: 'error'; details?: { error?: string } };
type ExpoApi = {
  chunkPushNotifications(messages: ExpoPushMessage[]): ExpoPushMessage[][];
  sendPushNotificationsAsync(messages: ExpoPushMessage[]): Promise<ExpoTicket[]>;
  chunkPushNotificationReceiptIds(receiptIds: string[]): string[][];
  getPushNotificationReceiptsAsync(receiptIds: string[]): Promise<Record<string, ExpoReceipt>>;
};

@Injectable()
export class NotificationService {
  private expo!: ExpoApi;
  private isExpoPushToken!: (token: string) => boolean;
  private fcm: Messaging | null = null;
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly gateway: NotificationsGateway,
    private readonly ticketQueue: TicketQueueService,
  ) {}

  async onModuleInit() {
    const { Expo } = await import('expo-server-sdk');
    this.isExpoPushToken = Expo.isExpoPushToken;
    this.expo = new Expo({ accessToken: process.env.EXPO_ACCESS_TOKEN }) as unknown as ExpoApi;
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      const credentials = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
      this.fcm = getMessaging(initializeApp({ credential: cert(credentials) }));
    }
  }

  private get queue() { return this.ticketQueue.queue; }

  async ticketEvent(notice: TicketNotice): Promise<void> {
    const ticket = await this.prisma.tenant(notice.organizationId, (tx) => tx.ticket.findFirst({
      where: { id: notice.ticketId, organizationId: notice.organizationId },
      include: { site: { select: { id: true, name: true } }, asset: { select: { name: true } }, raisedBy: { select: { id: true } }, assignedTo: { select: { user: { select: { name: true, email: true } } } } },
    }));
    if (!ticket) return;

    if (notice.event === 'created' || notice.event === 'reopened' || notice.event === 'transferred') {
      if (notice.event === 'transferred') await this.removeJob(this.etaJobId(notice));
      await this.queue.add('acceptance_timeout', notice, { jobId: this.acceptanceJobId(notice), delay: Math.max(0, ticket.acceptDeadlineAt.getTime() - Date.now()), attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: true, removeOnFail: true });
    } else if (notice.event === 'accepted') {
      await this.removeJob(this.acceptanceJobId(notice));
    } else if (notice.event === 'eta_set' || notice.event === 'eta_revised') {
      await this.removeJob(this.etaJobId(notice));
      if (ticket.etaAt) {
        const settings = await this.prisma.tenant(notice.organizationId, async (tx) => {
          const [site, org] = await Promise.all([
            tx.siteSettings.findFirst({ where: { organizationId: notice.organizationId, siteId: notice.siteId }, select: { etaOverrunAlerts: true } }),
            tx.organizationSettings.findUnique({ where: { organizationId: notice.organizationId }, select: { etaOverrunAlerts: true } }),
          ]);
          return site?.etaOverrunAlerts ?? org?.etaOverrunAlerts ?? true;
        });
        if (settings) await this.queue.add('eta_overrun', notice, { jobId: this.etaJobId(notice), delay: Math.max(0, ticket.etaAt.getTime() - Date.now()), attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: true, removeOnFail: true });
      }
    }

    const text = this.describe(notice.event, ticket.asset.name, ticket.site.name, ticket.etaMinutes);
    if (notice.event === 'accepted' && ticket.assignedTo) text.body = `${ticket.assignedTo.user.name || ticket.assignedTo.user.email} accepted the ticket for ${ticket.asset.name} at ${ticket.site.name}.`;
    if (notice.event === 'escalated' && ticket.targetTechnicianIds.length) {
      const selected = await this.prisma.tenant(notice.organizationId, (tx) => tx.membership.findMany({
        where: { organizationId: notice.organizationId, id: { in: ticket.targetTechnicianIds }, role: 'TECHNICIAN' },
        select: { user: { select: { name: true, email: true } } },
      }));
      const names = selected.map((member) => member.user.name || member.user.email);
      if (names.length) text.body = `${names.join(', ')} did not accept the ticket for ${ticket.asset.name} at ${ticket.site.name} before the acceptance deadline.`;
    }
    const targets = this.recipients(notice, ticket, await this.targets(notice.organizationId, notice.siteId, notice.event, ticket.raisedBy.id));
    const groupKey = this.groupKey(notice.event, notice.ticketId, notice.event === 'created' ? undefined : ticket.updatedAt.getTime());
    await this.prisma.tenant(notice.organizationId, (tx) => tx.notification.createMany({
      data: targets.map((target) => ({ organizationId: notice.organizationId, membershipId: target.id, siteId: notice.siteId, ticketId: notice.ticketId, groupKey, event: text.event, priority: text.priority, title: text.title, body: text.body })),
      skipDuplicates: true,
    }));

    const eventPayload = { organizationId: notice.organizationId, siteId: notice.siteId, ticketId: notice.ticketId, ticketNo: ticket.ticketNo, assetName: ticket.asset.name, status: ticket.status, etaAt: ticket.etaAt?.toISOString(), isEscalated: notice.event === 'escalated' || ticket.isEscalated };
    this.emitTicket(notice, eventPayload, targets);
    if (notice.event === 'accepted' || notice.event === 'transferred') await this.stopTechnicianAlerts(notice, notice.event === 'transferred' ? ticket.acceptDeadlineAt : undefined);
    if (notice.event === 'escalated') {
      await this.queue.add('critical_email_fallback', { organizationId: notice.organizationId, groupKey }, { jobId: this.emailJobId(notice), delay: 10 * 60_000, attempts: 3, backoff: { type: 'exponential', delay: 30_000 }, removeOnComplete: true, removeOnFail: true });
    }
    if (text.pushRoles.length) {
      await this.queue.add('push_notification', { notice, groupKey }, { jobId: this.pushJobId(notice, groupKey), attempts: 5, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: true, removeOnFail: true });
      await this.prisma.tenant(notice.organizationId, (tx) => tx.notification.updateMany({ where: { organizationId: notice.organizationId, groupKey, pushQueuedAt: null }, data: { pushQueuedAt: new Date() } }));
    }
  }

  async list(user: Principal, query: unknown) {
    const input = listSchema.parse(query);
    if (input.siteId && !user.allSites && !user.siteIds.includes(input.siteId)) throw new NotFoundException();
    return this.prisma.tenant(user.orgId, async (tx) => {
      const rows = await tx.notification.findMany({
        where: { organizationId: user.orgId, membershipId: user.membershipId, ...(input.siteId ? { siteId: input.siteId } : {}) },
        ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
        take: input.limit + 1, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { acknowledgedBy: { select: { user: { select: { name: true, email: true } } } }, claimedBy: { select: { user: { select: { name: true, email: true } } } } },
      });
      const hasMore = rows.length > input.limit;
      const items = rows.slice(0, input.limit);
      return { items, nextCursor: hasMore ? items.at(-1)?.id ?? null : null };
    });
  }

  async acknowledge(user: Principal, notificationId: string) {
    return this.updateSharedAlert(user, notificationId, 'acknowledge');
  }

  async claim(user: Principal, notificationId: string) {
    return this.updateSharedAlert(user, notificationId, 'claim');
  }

  private async updateSharedAlert(user: Principal, notificationId: string, action: 'acknowledge' | 'claim') {
    const found = await this.prisma.tenant(user.orgId, (tx) => tx.notification.findFirst({ where: { id: notificationId, organizationId: user.orgId, membershipId: user.membershipId }, include: { membership: { select: { role: true } } } }));
    if (!found) throw new NotFoundException();
    if (action === 'acknowledge' && found.priority === 'CRITICAL' && found.membership.role !== 'OWNER') throw new ForbiddenException();
    const now = new Date();
    const changed = await this.prisma.tenant(user.orgId, (tx) => tx.notification.updateMany({
      where: { organizationId: user.orgId, groupKey: found.groupKey, ...(action === 'acknowledge' ? { acknowledgedAt: null } : { claimedAt: null }) },
      data: action === 'acknowledge' ? { acknowledgedByMembershipId: user.membershipId, acknowledgedAt: now } : { claimedByMembershipId: user.membershipId, claimedAt: now },
    }));
    if (action === 'acknowledge' && found.priority === 'CRITICAL') await this.removeJob(`critical_email_${user.orgId}_${found.groupKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
    const event = action === 'acknowledge' ? 'alert.acknowledged' : 'alert.claimed';
    this.gateway.publishMany(this.alertRooms(user.orgId, found.siteId), event, { notificationId, groupKey: found.groupKey, byMembershipId: user.membershipId, changed: changed.count > 0 });
    return this.prisma.tenant(user.orgId, (tx) => tx.notification.findMany({ where: { organizationId: user.orgId, groupKey: found.groupKey }, select: { id: true, acknowledgedAt: true, acknowledgedByMembershipId: true, claimedAt: true, claimedByMembershipId: true } }));
  }

  async preferences(user: Principal) {
    return this.prisma.tenant(user.orgId, (tx) => tx.notificationPreference.findMany({ where: { organizationId: user.orgId, membershipId: user.membershipId } }));
  }

  async savePreferences(user: Principal, input: unknown) {
    const data = preferenceSchema.parse(input);
    if (data.siteId) {
      const site = await this.prisma.tenant(user.orgId, (tx) => tx.site.findFirst({ where: { id: data.siteId, organizationId: user.orgId }, select: { id: true } }));
      if (!site || (!user.allSites && !user.siteIds.includes(data.siteId))) throw new NotFoundException();
    }
    try { new Intl.DateTimeFormat('en', { timeZone: data.timeZone }); } catch { throw new BadRequestException('Unknown time zone'); }
    return this.prisma.tenant(user.orgId, async (tx) => {
      const existing = await tx.notificationPreference.findFirst({ where: { organizationId: user.orgId, membershipId: user.membershipId, siteId: data.siteId ?? null } });
      const values = { preferences: { pushEvents: data.pushEvents }, quietHoursStart: data.quietHoursStart ?? null, quietHoursEnd: data.quietHoursEnd ?? null, timeZone: data.timeZone };
      return existing
        ? tx.notificationPreference.update({ where: { id: existing.id }, data: values })
        : tx.notificationPreference.create({ data: { organizationId: user.orgId, membershipId: user.membershipId, siteId: data.siteId, ...values } });
    });
  }

  async registerDevice(user: Principal, input: unknown) {
    const data = deviceSchema.parse(input);
    const nativeAndroidToken = data.platform === 'android' && data.expoPushToken.length >= 50 && !/\s/.test(data.expoPushToken);
    if (!this.isExpoPushToken(data.expoPushToken) && !nativeAndroidToken) throw new BadRequestException({ code: 'INVALID_PUSH_TOKEN', message: 'A valid device push token is required' });
    try {
      return await this.prisma.tenant(user.orgId, async (tx) => {
        const existing = await tx.deviceToken.findUnique({ where: { expoPushToken: data.expoPushToken } });
        return existing
          ? tx.deviceToken.update({ where: { id: existing.id }, data: { organizationId: user.orgId, membershipId: user.membershipId, platform: data.platform, active: true } })
          : tx.deviceToken.create({ data: { organizationId: user.orgId, membershipId: user.membershipId, expoPushToken: data.expoPushToken, platform: data.platform } });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new BadRequestException({ code: 'DEVICE_TOKEN_IN_USE', message: 'This device token is already registered to another membership' });
      throw error;
    }
  }

  async handleCriticalEmail(organizationId: string, groupKey: string) {
    const ownerNotices = await this.prisma.tenant(organizationId, (tx) => tx.notification.findMany({ where: { organizationId, groupKey, priority: 'CRITICAL', acknowledgedAt: null, emailFallbackSentAt: null, membership: { role: 'OWNER', active: true } }, include: { membership: { include: { user: { select: { email: true } } } } } }));
    if (!ownerNotices.length) return;
    await Promise.all([...new Set(ownerNotices.map((notice) => notice.membership.user.email))].map((email) => this.email.send(email, 'Critical maintenance alert', `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/tickets/${ownerNotices[0]?.ticketId ?? ''}`)));
    await this.prisma.tenant(organizationId, (tx) => tx.notification.updateMany({ where: { organizationId, groupKey, emailFallbackSentAt: null }, data: { emailFallbackSentAt: new Date() } }));
  }

  async sendPushJob(notice: TicketNotice, groupKey: string) {
    const ticket = await this.prisma.tenant(notice.organizationId, (tx) => tx.ticket.findFirst({ where: { id: notice.ticketId, organizationId: notice.organizationId }, select: { status: true, acceptDeadlineAt: true } }));
    if (!ticket) return;
    const notifications = await this.prisma.tenant(notice.organizationId, (tx) => tx.notification.findMany({ where: { organizationId: notice.organizationId, groupKey, ticketId: notice.ticketId, membership: { active: true } }, select: { membershipId: true, title: true, body: true, priority: true, membership: { select: { role: true } } } }));
    if (!notifications.length) return;
    const targets = notifications.map((row) => ({ id: row.membershipId, role: row.membership.role }));
    const first = notifications[0]!;
    const text: NoticeText = { event: `ticket.${notice.event}`, title: first.title, body: first.body, priority: first.priority, pushRoles: this.describe(notice.event, '', '', null).pushRoles };
    const offerExpired = ['created', 'reopened', 'transferred'].includes(notice.event) && (ticket.status !== 'RAISED' || ticket.acceptDeadlineAt.getTime() <= Date.now());
    await this.sendPush(notice, text, offerExpired ? targets.filter((target) => target.role !== 'TECHNICIAN') : targets, ticket.acceptDeadlineAt);
  }

  async releasePushQueue(organizationId: string, groupKey: string) {
    await this.prisma.tenant(organizationId, (tx) => tx.notification.updateMany({ where: { organizationId, groupKey, pushQueuedAt: { not: null } }, data: { pushQueuedAt: null } }));
  }

  async handlePushReceipts(organizationId: string, receiptRefs: PushReceiptRef[]) {
    for (const chunk of this.expo.chunkPushNotificationReceiptIds(receiptRefs.map((receipt) => receipt.id))) {
      const receipts = await this.expo.getPushNotificationReceiptsAsync(chunk);
      for (const [receiptId, receipt] of Object.entries(receipts)) {
        if (receipt.status === 'error' && receipt.details?.error === 'DeviceNotRegistered') {
          const token = receiptRefs.find((item) => item.id === receiptId)?.token;
          if (token) await this.prisma.tenant(organizationId, (tx) => tx.deviceToken.updateMany({ where: { expoPushToken: token }, data: { active: false } }));
        }
      }
    }
  }

  async recovery(): Promise<void> {
    const organizations = await this.prisma.organization.findMany({ where: { active: true }, select: { id: true } });
    for (const { id: organizationId } of organizations) {
      const tickets = await this.prisma.tenant(organizationId, (tx) => tx.ticket.findMany({
        where: { OR: [{ status: 'RAISED' }, { status: 'REPAIR_IN_PROGRESS', etaAt: { not: null }, etaOverrunAt: null }] },
        select: { id: true, siteId: true, status: true, isEscalated: true, acceptDeadlineAt: true, etaAt: true },
      }));
      for (const ticket of tickets) {
        if (ticket.status === 'RAISED') {
          const event = ticket.isEscalated ? 'escalated' : 'created';
          const groupKey = this.groupKey(event, ticket.id);
          const exists = await this.prisma.tenant(organizationId, (tx) => tx.notification.findFirst({ where: { organizationId, groupKey }, select: { id: true } }));
          if (!exists) {
            await this.ticketEvent({ organizationId, siteId: ticket.siteId, ticketId: ticket.id, event });
            continue;
          }
          if (ticket.isEscalated) continue;
        }
        const kind = ticket.status === 'RAISED' ? 'acceptance_timeout' : 'eta_overrun';
        const deadline = ticket.status === 'RAISED' ? ticket.acceptDeadlineAt : ticket.etaAt;
        if (!deadline) continue;
        const notice: TicketNotice = { organizationId, siteId: ticket.siteId, ticketId: ticket.id, event: ticket.status === 'RAISED' ? 'escalated' : 'eta_overrun' };
        await this.queue.add(kind, notice, { jobId: kind === 'acceptance_timeout' ? this.acceptanceJobId(notice) : this.etaJobId(notice), delay: Math.max(0, deadline.getTime() - Date.now()), attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: true, removeOnFail: true });
      }
      const pendingNotifications = await this.prisma.tenant(organizationId, (tx) => tx.notification.findMany({ where: { organizationId, pushQueuedAt: null, event: { in: ['ticket.created', 'ticket.reopened', 'ticket.transferred', 'ticket.accepted', 'ticket.eta_set', 'ticket.eta_revised', 'ticket.resolved', 'ticket.closed', 'ticket.escalated', 'ticket.eta_overrun', 'ticket.supervisor_handoff'] }, ticketId: { not: null } }, select: { groupKey: true, siteId: true, ticketId: true, event: true } }));
      for (const row of new Map(pendingNotifications.map((item) => [item.groupKey, item])).values()) {
        if (!row.siteId || !row.ticketId) continue;
        const event = row.event.replace('ticket.', '') as TicketNotice['event'];
        const notice: TicketNotice = { organizationId, siteId: row.siteId, ticketId: row.ticketId, event };
        await this.queue.add('push_notification', { notice, groupKey: row.groupKey }, { jobId: this.pushJobId(notice, row.groupKey), attempts: 5, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: true, removeOnFail: true });
        await this.prisma.tenant(organizationId, (tx) => tx.notification.updateMany({ where: { organizationId, groupKey: row.groupKey, pushQueuedAt: null }, data: { pushQueuedAt: new Date() } }));
      }
      const pendingEmails = await this.prisma.tenant(organizationId, (tx) => tx.notification.findMany({ where: { organizationId, priority: 'CRITICAL', acknowledgedAt: null, emailFallbackSentAt: null, membership: { role: 'OWNER', active: true } }, select: { groupKey: true, createdAt: true } }));
      for (const row of new Map(pendingEmails.map((item) => [item.groupKey, item])).values()) {
        await this.queue.add('critical_email_fallback', { organizationId, groupKey: row.groupKey }, { jobId: `critical_email_${organizationId}_${row.groupKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`, delay: Math.max(0, row.createdAt.getTime() + 10 * 60_000 - Date.now()), attempts: 3, backoff: { type: 'exponential', delay: 30_000 }, removeOnComplete: true, removeOnFail: true });
      }
    }
  }

  async handleAcceptanceTimeout(notice: TicketNotice): Promise<void> {
    const changed = await this.prisma.tenant(notice.organizationId, async (tx) => {
      const updated = await tx.ticket.updateMany({ where: { id: notice.ticketId, organizationId: notice.organizationId, siteId: notice.siteId, status: 'RAISED', isEscalated: false, acceptDeadlineAt: { lte: new Date() } }, data: { isEscalated: true } });
      if (updated.count) await tx.ticketEvent.create({ data: { organizationId: notice.organizationId, ticketId: notice.ticketId, type: 'ACCEPTANCE_ESCALATED', fromStatus: 'RAISED', toStatus: 'RAISED', details: { acceptDeadlineAt: (await tx.ticket.findUniqueOrThrow({ where: { id: notice.ticketId }, select: { acceptDeadlineAt: true } })).acceptDeadlineAt.toISOString() } } });
      return updated.count;
    });
    if (changed) await this.ticketEvent({ ...notice, event: 'escalated' });
  }

  async handleEtaOverrun(notice: TicketNotice): Promise<void> {
    const shouldAlert = await this.prisma.tenant(notice.organizationId, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: notice.ticketId, organizationId: notice.organizationId, siteId: notice.siteId, status: 'REPAIR_IN_PROGRESS', etaAt: { lte: new Date() } }, select: { etaAt: true } });
      if (!ticket) return false;
      const [site, org] = await Promise.all([
        tx.siteSettings.findFirst({ where: { organizationId: notice.organizationId, siteId: notice.siteId }, select: { etaOverrunAlerts: true } }),
        tx.organizationSettings.findUnique({ where: { organizationId: notice.organizationId }, select: { etaOverrunAlerts: true } }),
      ]);
      const alertsEnabled = site?.etaOverrunAlerts ?? org?.etaOverrunAlerts ?? true;
      const updated = await tx.ticket.updateMany({ where: { id: notice.ticketId, organizationId: notice.organizationId, status: 'REPAIR_IN_PROGRESS', etaOverrunAt: null, etaAt: { lte: new Date() } }, data: { etaOverrunAt: new Date() } });
      if (updated.count && alertsEnabled) await tx.ticketEvent.create({ data: { organizationId: notice.organizationId, ticketId: notice.ticketId, type: 'ETA_OVERRUN', fromStatus: 'REPAIR_IN_PROGRESS', toStatus: 'REPAIR_IN_PROGRESS', details: { etaAt: ticket.etaAt?.toISOString() } } });
      return updated.count > 0 && alertsEnabled;
    });
    if (shouldAlert) await this.ticketEvent({ ...notice, event: 'eta_overrun' });
  }

  private describe(event: TicketNotice['event'], asset: string, site: string, etaMinutes: number | null): NoticeText {
    const base = { event: `ticket.${event}`, pushRoles: [] as string[] };
    switch (event) {
      case 'created': return { ...base, title: 'New maintenance ticket', body: `${asset} needs attention at ${site}.`, priority: 'NORMAL', pushRoles: ['TECHNICIAN', 'OWNER'] };
      case 'reopened': return { ...base, title: 'Repair needs attention again', body: `${asset} is still broken at ${site}. Accept the reopened ticket.`, priority: 'HIGH', pushRoles: ['TECHNICIAN', 'OWNER'] };
      case 'transferred': return { ...base, title: 'Maintenance ticket transferred', body: `${asset} at ${site} has a new technician assignment. Open the ticket to review it.`, priority: 'HIGH', pushRoles: ['TECHNICIAN', 'SUPERVISOR', 'OWNER'] };
      case 'accepted': return { ...base, title: 'Ticket accepted', body: `A technician accepted the ticket for ${asset}.`, priority: 'NORMAL', pushRoles: ['SUPERVISOR', 'OWNER'] };
      case 'eta_set': return { ...base, title: 'Repair ETA set', body: `${asset} is expected to be ready in ${etaMinutes ?? 'an unknown number of'} minutes.`, priority: 'NORMAL', pushRoles: ['SUPERVISOR', 'OWNER'] };
      case 'eta_revised': return { ...base, title: 'Repair ETA extended', body: `The repair estimate for ${asset} at ${site} has changed. Open the ticket for the reason and new deadline.`, priority: 'HIGH', pushRoles: ['SUPERVISOR', 'OWNER'] };
      case 'resolved': return { ...base, title: 'Repair completed', body: `${asset} has been marked as resolved. Please verify the machine.`, priority: 'NORMAL', pushRoles: ['SUPERVISOR', 'OWNER'] };
      case 'closed': return { ...base, title: 'Ticket closed', body: `The maintenance ticket for ${asset} is closed.`, priority: 'NORMAL', pushRoles: ['TECHNICIAN', 'OWNER'] };
      case 'escalated': return { ...base, title: 'Critical: ticket not accepted', body: `No technician accepted the ticket for ${asset} at ${site} before its deadline.`, priority: 'CRITICAL', pushRoles: ['TECHNICIAN', 'SUPERVISOR', 'SITE_MANAGER', 'ADMIN', 'OWNER'] };
      case 'eta_overrun': return { ...base, title: 'Repair ETA exceeded', body: `${asset} is still under maintenance past its estimated completion time.`, priority: 'HIGH', pushRoles: ['SUPERVISOR', 'SITE_MANAGER', 'ADMIN', 'OWNER'] };
      case 'supervisor_handoff': return { ...base, title: 'Ticket handed over to you', body: `You are now responsible for ${asset} at ${site}. Review the repair and close the ticket after verification.`, priority: 'HIGH', pushRoles: ['SUPERVISOR'] };
    }
  }

  private recipients(notice: TicketNotice, ticket: { targetTechnicianIds: string[]; assignedToMembershipId: string | null; responsibleSupervisorMembershipId: string }, targets: Target[]): Target[] {
    return targets.filter((target) => {
      if (target.role === 'OWNER') return notice.event !== 'supervisor_handoff';
      if (target.role === 'SUPERVISOR') return target.id === ticket.responsibleSupervisorMembershipId && !['created', 'reopened', 'closed'].includes(notice.event);
      if (target.role === 'TECHNICIAN') {
        if (notice.event === 'closed') return target.id === ticket.assignedToMembershipId;
        if (['created', 'reopened', 'transferred'].includes(notice.event)) return !ticket.targetTechnicianIds.length || ticket.targetTechnicianIds.includes(target.id);
        return notice.event === 'escalated';
      }
      return notice.event === 'escalated' || notice.event === 'eta_overrun';
    });
  }

  private async targets(orgId: string, siteId: string, event: TicketNotice['event'], raisedById: string): Promise<Target[]> {
    const allowed: Role[] = event === 'created' || event === 'reopened' || event === 'transferred' || event === 'closed' || event === 'escalated' ? ['TECHNICIAN', 'SUPERVISOR', 'SITE_MANAGER', 'ADMIN', 'OWNER'] : ['SUPERVISOR', 'SITE_MANAGER', 'ADMIN', 'OWNER'];
    return this.prisma.tenant(orgId, async (tx) => {
      const rows = await tx.membership.findMany({ where: { organizationId: orgId, active: true, role: { in: allowed } }, include: { user: { select: { name: true, email: true } }, sites: { select: { siteId: true } } } });
      const targets = rows.filter((row) => row.role === 'OWNER' || (row.allSites || row.sites.some((site) => site.siteId === siteId)));
      if (event === 'escalated') {
        const [siteSettings, organizationSettings] = await Promise.all([
          tx.siteSettings.findFirst({ where: { organizationId: orgId, siteId }, select: { crossSiteFallback: true } }),
          tx.organizationSettings.findUnique({ where: { organizationId: orgId }, select: { crossSiteFallback: true } }),
        ]);
        if (siteSettings?.crossSiteFallback ?? organizationSettings?.crossSiteFallback ?? false) {
          targets.push(...rows.filter((row) => row.role === 'TECHNICIAN' && row.sites.some((site) => site.siteId !== siteId)));
        }
      }
      const creator = await tx.membership.findFirst({ where: { id: raisedById, organizationId: orgId, active: true }, include: { user: { select: { name: true, email: true } }, sites: { select: { siteId: true } } } });
      if (creator && !targets.some((target) => target.id === creator.id)) targets.push(creator);
      return targets.map((target) => ({ id: target.id, role: target.role, name: target.user.name, email: target.user.email, assignedSiteIds: target.sites.map((site) => site.siteId), allSites: target.allSites }));
    });
  }

  private async sendPush(notice: TicketNotice, text: NoticeText, targets: Pick<Target, 'id' | 'role'>[], acceptDeadlineAt: Date) {
    const pushTargets = targets.filter((target) => text.pushRoles.includes(target.role));
    if (!pushTargets.length) return;
    const prefs = await this.prisma.tenant(notice.organizationId, (tx) => tx.notificationPreference.findMany({ where: { organizationId: notice.organizationId, membershipId: { in: pushTargets.map((target) => target.id) }, OR: [{ siteId: notice.siteId }, { siteId: null }] } }));
    const rows = await this.prisma.tenant(notice.organizationId, (tx) => tx.deviceToken.findMany({ where: { organizationId: notice.organizationId, membershipId: { in: pushTargets.map((target) => target.id) }, active: true } }));
    const messages: ExpoPushMessage[] = [];
    const fcmTokens: { token: string; channelId: string; technicianOffer: boolean }[] = [];
    for (const row of rows) {
      const isExpo = this.isExpoPushToken(row.expoPushToken);
      if (!isExpo && row.platform !== 'android') continue;
      const preference = prefs.find((item) => item.membershipId === row.membershipId && item.siteId === notice.siteId) ?? prefs.find((item) => item.membershipId === row.membershipId && item.siteId === null);
      const preferenceJson = preference?.preferences as { pushEvents?: Record<string, boolean> } | undefined;
      if (!shouldSendPush(preference ? { ...preferenceJson, quietHoursStart: preference.quietHoursStart, quietHoursEnd: preference.quietHoursEnd, timeZone: preference.timeZone } : null, text.event, text.priority, new Date())) continue;
      const technicianOffer = pushTargets.some((target) => target.id === row.membershipId && target.role === 'TECHNICIAN') && (notice.event === 'created' || notice.event === 'reopened' || notice.event === 'transferred');
      const channelId = technicianOffer ? isExpo ? 'TicketAlerts' : 'TicketAlertsV2' : text.priority === 'CRITICAL' ? 'TicketCriticalV1' : text.priority === 'LOW' ? 'Low' : 'TicketUpdatesV1';
      if (isExpo) messages.push({ to: row.expoPushToken, title: text.title, body: text.body, sound: 'default', priority: text.priority === 'CRITICAL' || text.priority === 'HIGH' ? 'high' : 'default', channelId, data: { type: 'ticket', ticketId: notice.ticketId, alertKind: channelId === 'TicketAlerts' ? 'technician-offer' : 'other', url: `maintenance://ticket/${notice.ticketId}` } });
      else fcmTokens.push({ token: row.expoPushToken, channelId, technicianOffer });
    }
    if (fcmTokens.length && !this.fcm) throw new Error('Firebase push credentials are not configured for Android device notifications');
    if (this.fcm) await Promise.all(fcmTokens.map(async ({ token, channelId, technicianOffer }) => {
      try {
        await this.fcm!.send(technicianOffer
          ? { token, data: { type: 'ticket', ticketId: notice.ticketId, alertKind: 'technician-offer', title: text.title, body: text.body, deadlineAt: acceptDeadlineAt.toISOString() }, android: { priority: 'high', ttl: Math.max(0, acceptDeadlineAt.getTime() - Date.now()) } }
          : { token, notification: { title: text.title, body: text.body }, data: { type: 'ticket', ticketId: notice.ticketId, alertKind: 'other' }, android: { priority: 'high', notification: { channelId, sound: 'default', visibility: 'public', priority: 'max' } } });
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') await this.prisma.tenant(notice.organizationId, (tx) => tx.deviceToken.updateMany({ where: { expoPushToken: token }, data: { active: false } }));
        else console.warn('FCM ticket alert failed', code ?? error);
      }
    }));
    const receiptRefs: PushReceiptRef[] = [];
    for (const chunk of this.expo.chunkPushNotifications(messages)) {
      const tickets = await this.expo.sendPushNotificationsAsync(chunk);
      for (let index = 0; index < tickets.length; index++) {
        const receipt = tickets[index];
        const token = chunk[index]?.to;
        if (receipt?.status === 'ok' && typeof token === 'string') receiptRefs.push({ id: receipt.id, token });
      }
    }
    if (receiptRefs.length) await this.queue.add('push_receipts', { organizationId: notice.organizationId, receiptRefs }, { jobId: `push_receipts_${notice.organizationId}_${notice.ticketId}_${Date.now()}`, delay: 15 * 60_000, attempts: 4, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: true, removeOnFail: true });
  }

  private async stopTechnicianAlerts(notice: TicketNotice, newDeadline?: Date) {
    if (!this.fcm) return;
    const devices = await this.prisma.tenant(notice.organizationId, (tx) => tx.deviceToken.findMany({
      where: { organizationId: notice.organizationId, active: true, platform: 'android', membership: { role: 'TECHNICIAN' } },
      select: { expoPushToken: true },
    }));
    await Promise.all(devices.filter((device) => !this.isExpoPushToken(device.expoPushToken)).map(async (device) => {
      try { await this.fcm!.send({ token: device.expoPushToken, data: { alertKind: 'technician-stop', ticketId: notice.ticketId, ...(newDeadline ? { stopBeforeDeadlineAt: newDeadline.toISOString() } : {}) }, android: { priority: 'high', ttl: 60_000 } }); }
      catch (error) { console.warn('FCM stop alert failed', (error as { code?: string }).code ?? error); }
    }));
  }

  private emitTicket(notice: TicketNotice, payload: Record<string, unknown>, targets: Target[]) {
    const prefix = `org:${notice.organizationId}`;
    const commonRooms = [`${prefix}:owner`, `${prefix}:site:${notice.siteId}:members`, `${prefix}:site:${notice.siteId}:managers`, `${prefix}:site:${notice.siteId}:supervisors`];
    const event = notice.event === 'escalated' ? 'ticket.escalated' : notice.event === 'eta_overrun' ? 'ticket.eta_overrun' : `ticket.${notice.event}`;
    const rooms = notice.event === 'created' || notice.event === 'reopened' || notice.event === 'transferred' ? [`${prefix}:site:${notice.siteId}:techs`, ...commonRooms] : commonRooms;
    rooms.push(...targets.map((target) => `${prefix}:member:${target.id}`));
    this.gateway.publishMany(rooms, event, payload);
    if (notice.event === 'created' || notice.event === 'reopened' || notice.event === 'eta_set' || notice.event === 'resolved') this.gateway.publish(`${prefix}:site:${notice.siteId}:supervisors`, 'machine.status_changed', payload);
  }

  private alertRooms(orgId: string, siteId: string | null) { return [`org:${orgId}:owner`, ...(siteId ? [`org:${orgId}:site:${siteId}:members`, `org:${orgId}:site:${siteId}:managers`] : [])]; }
  private groupKey(event: string, ticketId: string, version?: number) { return `${event}_${ticketId}${version ? `_${version}` : ''}`; }
  private acceptanceJobId(notice: TicketNotice) { return `accept_${notice.organizationId}_${notice.ticketId}`; }
  private etaJobId(notice: TicketNotice) { return `eta_${notice.organizationId}_${notice.ticketId}`; }
  private emailJobId(notice: TicketNotice) { return `critical_email_${notice.organizationId}_${this.groupKey(notice.event, notice.ticketId).replace(/[^a-zA-Z0-9_-]/g, '_')}`; }
  private pushJobId(notice: TicketNotice, groupKey: string) { return `push_${notice.organizationId}_${groupKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`; }
  private async removeJob(id: string) { const job = await this.queue.getJob(id); if (job) await job.remove().catch(() => undefined); }
}
