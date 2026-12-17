import { CanActivate, createParamDecorator, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from './prisma.service';
import type { Role } from '@prisma/client';

export type Principal = { sub: string; orgId: string; membershipId: string; role: Role; allSites: boolean; siteIds: string[] };
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): Principal => ctx.switchToHttp().getRequest().user as Principal);
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);

@Injectable()
export class AccessGuard implements CanActivate {
  // shortcut: counters are process-local; move this bucket to Redis before running multiple API replicas.
  private readonly orgBuckets = new Map<string, { startedAt: number; count: number }>();
  private nextCleanup = 0;
  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}
  async canActivate(ctx: ExecutionContext) {
    const request = ctx.switchToHttp().getRequest<{ headers: Record<string, string>; user?: Principal }>();
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token || !process.env.JWT_ACCESS_SECRET) throw new UnauthorizedException();
    let claims: Principal;
    try { claims = await this.jwt.verifyAsync<Principal>(token, { secret: process.env.JWT_ACCESS_SECRET }); }
    catch { throw new UnauthorizedException(); }
    this.limitOrganization(claims.orgId);
    const current = await this.prisma.tenant(claims.orgId, (tx) => tx.membership.findFirst({
      where: { id: claims.membershipId, userId: claims.sub, organizationId: claims.orgId, active: true, organization: { active: true } },
      include: { sites: { select: { siteId: true } } },
    }));
    if (!current) throw new UnauthorizedException();
    if (current.role === 'SITE_MANAGER' && (current.allSites || current.sites.length !== 1)) throw new ForbiddenException('Factory head must be assigned to exactly one factory');
    request.user = { ...claims, role: current.role, allSites: current.allSites, siteIds: current.sites.map((site) => site.siteId) };
    return true;
  }

  private limitOrganization(orgId: string) {
    const now = Date.now();
    if (now >= this.nextCleanup) {
      for (const [id, bucket] of this.orgBuckets) if (now - bucket.startedAt >= 60_000) this.orgBuckets.delete(id);
      this.nextCleanup = now + 60_000;
    }
    const bucket = this.orgBuckets.get(orgId);
    if (!bucket || now - bucket.startedAt >= 60_000) this.orgBuckets.set(orgId, { startedAt: now, count: 1 });
    else if (++bucket.count > 300) throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext) {
    const roles = this.reflector.getAllAndOverride<Role[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user = ctx.switchToHttp().getRequest<{ user: Principal }>().user;
    if (!roles.includes(user.role)) throw new ForbiddenException();
    return true;
  }
}

@Injectable()
export class OwnerGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    if (ctx.switchToHttp().getRequest<{ user: Principal }>().user.role !== 'OWNER') throw new ForbiddenException();
    return true;
  }
}

@Injectable()
export class SiteAccessGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}
  async canActivate(ctx: ExecutionContext) {
    const request = ctx.switchToHttp().getRequest<{ user: Principal; params: Record<string, string> }>();
    let siteId = request.params.siteId ?? request.params.id;
    let ticketScopeGranted = false;
    if (request.params.ticketId) {
      const ticket = await this.prisma.tenant(request.user.orgId, (tx) => tx.ticket.findFirst({
        where: { id: request.params.ticketId, organizationId: request.user.orgId }, select: { siteId: true, status: true, isEscalated: true, assignedToMembershipId: true },
      }));
      if (!ticket) throw new ForbiddenException();
      siteId = ticket.siteId;
      if (!request.user.allSites && !request.user.siteIds.includes(siteId) && request.user.role === 'TECHNICIAN') {
        if (ticket.assignedToMembershipId === request.user.membershipId) ticketScopeGranted = true;
        else if (ticket.status === 'RAISED' && ticket.isEscalated) {
          ticketScopeGranted = await this.prisma.tenant(request.user.orgId, async (tx) => {
            const [site, org] = await Promise.all([
              tx.siteSettings.findFirst({ where: { organizationId: request.user.orgId, siteId }, select: { crossSiteFallback: true } }),
              tx.organizationSettings.findUnique({ where: { organizationId: request.user.orgId }, select: { crossSiteFallback: true } }),
            ]);
            return site?.crossSiteFallback ?? org?.crossSiteFallback ?? false;
          });
        }
      }
    } else if (request.params.assetId) {
      const asset = await this.prisma.tenant(request.user.orgId, (tx) => tx.asset.findFirst({
        where: { id: request.params.assetId, organizationId: request.user.orgId }, select: { siteId: true },
      }));
      if (!asset) throw new ForbiddenException();
      siteId = asset.siteId;
    }
    if (!siteId) return true;
    if (request.user.allSites) return true;
    if (ticketScopeGranted) return true;
    // Token site scopes can become stale when access is revoked; confirm against the current membership.
    const assignment = request.user.allSites ? { siteId } : await this.prisma.tenant(request.user.orgId, (tx) => tx.membershipSite.findFirst({
      where: { organizationId: request.user.orgId, membershipId: request.user.membershipId, siteId }, select: { siteId: true },
    }));
    if (!assignment) throw new ForbiddenException();
    return true;
  }
}
