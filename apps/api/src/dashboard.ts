import { Controller, ForbiddenException, Get, Injectable, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AccessGuard, CurrentUser } from './guards';
import type { Principal } from './guards';
import { PrismaService } from './prisma.service';
import { StorageService } from './storage.service';
import { downtimeMinutesInMonth, downtimeMonths } from './monthly-downtime';

const querySchema = z.object({ siteId: z.string().uuid().optional(), status: z.enum(['RUNNING', 'BROKEN', 'UNDER_MAINTENANCE']).optional() }).strict();

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  private scope(user: Principal, siteId?: string) {
    if (siteId && !user.allSites && !user.siteIds.includes(siteId)) throw new ForbiddenException();
    return siteId ? [siteId] : user.allSites ? undefined : user.siteIds;
  }

  async summary(user: Principal, input: unknown) {
    const { siteId } = querySchema.parse(input);
    const siteIds = this.scope(user, siteId);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const where = { organizationId: user.orgId, ...(siteIds ? { siteId: { in: siteIds } } : {}) };
      const [assets, openTickets] = await Promise.all([
        tx.asset.groupBy({ by: ['status'], where, _count: { _all: true } }),
        tx.ticket.count({ where: { ...where, status: { not: 'CLOSED' } } }),
      ]);
      const counts = Object.fromEntries(assets.map((row) => [row.status, row._count._all]));
      return { running: counts.RUNNING ?? 0, broken: counts.BROKEN ?? 0, underMaintenance: counts.UNDER_MAINTENANCE ?? 0, openTickets, serverTime: new Date().toISOString() };
    });
  }

  async bySite(user: Principal) {
    const siteIds = this.scope(user);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const sites = await tx.site.findMany({ where: { organizationId: user.orgId, ...(siteIds ? { id: { in: siteIds } } : {}) }, orderBy: { name: 'asc' }, select: { id: true, name: true, code: true } });
      const ids = sites.map((site) => site.id);
      const [assets, tickets] = await Promise.all([
        tx.asset.groupBy({ by: ['siteId', 'status'], where: { organizationId: user.orgId, siteId: { in: ids } }, _count: { _all: true } }),
        tx.ticket.groupBy({ by: ['siteId'], where: { organizationId: user.orgId, siteId: { in: ids }, status: { not: 'CLOSED' } }, _count: { _all: true } }),
      ]);
      return sites.map((site) => {
        const count = (status: string) => assets.find((row) => row.siteId === site.id && row.status === status)?._count._all ?? 0;
        return { ...site, running: count('RUNNING'), broken: count('BROKEN'), underMaintenance: count('UNDER_MAINTENANCE'), openTickets: tickets.find((row) => row.siteId === site.id)?._count._all ?? 0 };
      });
    });
  }

  async downtimeByMonth(user: Principal) {
    if (!['OWNER', 'ADMIN', 'SITE_MANAGER'].includes(user.role)) throw new ForbiddenException();
    const now = new Date();
    const months = downtimeMonths(now);
    const siteIds = this.scope(user);
    const tickets = await this.prisma.tenant(user.orgId, (tx) => tx.ticket.findMany({
      where: { organizationId: user.orgId, ...(siteIds ? { siteId: { in: siteIds } } : {}), brokenSince: { lt: months[0]!.end }, OR: [{ resolvedAt: { gt: months[2]!.start } }, { resolvedAt: null }] },
      select: { siteId: true, assetId: true, brokenSince: true, resolvedAt: true },
    }));
    return { months: months.map((month) => {
      const byUnit: Record<string, number> = {};
      const byMachine: Record<string, number> = {};
      for (const ticket of tickets) {
        const minutes = downtimeMinutesInMonth(ticket.brokenSince, ticket.resolvedAt, month, now);
        if (!minutes) continue;
        byUnit[ticket.siteId] = (byUnit[ticket.siteId] ?? 0) + minutes;
        byMachine[ticket.assetId] = (byMachine[ticket.assetId] ?? 0) + minutes;
      }
      return { key: month.key, label: month.label, byUnit, byMachine };
    }), serverTime: now.toISOString() };
  }

  async machines(user: Principal, input: unknown) {
    const query = querySchema.parse(input);
    const siteIds = this.scope(user, query.siteId);
    const machines = await this.prisma.tenant(user.orgId, (tx) => tx.asset.findMany({
      where: { organizationId: user.orgId, ...(siteIds ? { siteId: { in: siteIds } } : {}), ...(query.status ? { status: query.status } : {}) },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
      include: { site: { select: { id: true, name: true, code: true } }, category: { select: { name: true } }, tickets: { where: { status: { not: 'CLOSED' } }, orderBy: { createdAt: 'desc' }, take: 1, include: {
        raisedBy: { select: { user: { select: { name: true, email: true, phone: true } } } }, assignedTo: { select: { user: { select: { name: true, email: true, phone: true } } } }, attachments: true,
        events: { orderBy: { createdAt: 'desc' }, take: 20 }, comments: { orderBy: { createdAt: 'desc' }, take: 20, include: { author: { select: { user: { select: { name: true, email: true } } } } } },
      } } },
    }));
    const targetIds = [...new Set(machines.flatMap((asset) => asset.tickets[0]?.targetTechnicianIds ?? []))];
    const targetMembers = targetIds.length ? await this.prisma.tenant(user.orgId, (tx) => tx.membership.findMany({ where: { organizationId: user.orgId, id: { in: targetIds }, role: 'TECHNICIAN' }, select: { id: true, user: { select: { name: true, email: true } } } })) : [];
    const targetById = new Map(targetMembers.map((member) => [member.id, { id: member.id, name: member.user.name || member.user.email }]));
    const rows = await Promise.all(machines.map(async (asset) => ({ ...asset, activeTicket: asset.tickets[0] ? {
      ...asset.tickets[0], targetTechnicians: asset.tickets[0].targetTechnicianIds.map((id) => targetById.get(id)).filter((member) => member != null), attachments: await Promise.all(asset.tickets[0].attachments.map(async (attachment) => ({ ...attachment, url: await this.storage.readUrl(attachment.storageKey) }))),
    } : null })));
    return { items: rows, serverTime: new Date().toISOString() };
  }
}

@Controller('dashboard')
@UseGuards(AccessGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}
  @Get('summary') summary(@CurrentUser() user: Principal, @Query() query: unknown) { return this.dashboard.summary(user, query); }
  @Get('by-site') bySite(@CurrentUser() user: Principal) { return this.dashboard.bySite(user); }
  @Get('downtime-months') downtimeByMonth(@CurrentUser() user: Principal) { return this.dashboard.downtimeByMonth(user); }
  @Get('machines') machines(@CurrentUser() user: Principal, @Query() query: unknown) { return this.dashboard.machines(user, query); }
}
