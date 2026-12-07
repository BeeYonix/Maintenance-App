import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from './prisma.service';
import type { Principal } from './guards';

type Resource = 'sites' | 'users' | 'assets' | 'owners';
export const freePlanLimits: Record<Resource, number> = { sites: 3, owners: 2, users: 10, assets: 100 };
export const PlanLimit = (resource: Resource) => SetMetadata('plan-resource', resource);

@Injectable()
export class PlanLimitsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const resource = this.reflector.getAllAndOverride<Resource>('plan-resource', [context.getHandler(), context.getClass()]);
    if (!resource) return true;
    const request = context.switchToHttp().getRequest<{ user: Principal; body?: { role?: string } }>();
    const user = request.user;
    const limitField = { sites: 'maxSites', users: 'maxUsers', assets: 'maxAssets', owners: 'maxOwners' } as const;
    const resources: Resource[] = resource === 'users' && request.body?.role === 'OWNER' ? ['users', 'owners'] : [resource];
    const limits = await this.prisma.tenant(user.orgId, async (tx) => {
      const subscription = await tx.subscription.findUnique({ where: { organizationId: user.orgId }, include: { plan: true } });
      const output: { resource: Resource; limit: number | null; count: number }[] = [];
      for (const current of resources) {
        const freePlan = subscription?.plan.name === 'Free';
        const configuredLimit = subscription?.plan[limitField[current]] ?? null;
        const limit = freePlan
          ? process.env.FREE_PLAN_LIMITS_ENABLED === 'true' ? configuredLimit ?? freePlanLimits[current] : null
          : configuredLimit;
        if (limit === null) { output.push({ resource: current, limit, count: 0 }); continue; }
        const count = current === 'sites'
          ? await tx.site.count({ where: { organizationId: user.orgId } })
          : current === 'assets'
            ? await tx.asset.count({ where: { organizationId: user.orgId } })
            : current === 'owners'
              ? await tx.membership.count({ where: { organizationId: user.orgId, role: 'OWNER', active: true } }) + await tx.invitation.count({ where: { organizationId: user.orgId, role: 'OWNER', acceptedAt: null, expiresAt: { gt: new Date() } } })
              : await tx.membership.count({ where: { organizationId: user.orgId, active: true } }) + await tx.invitation.count({ where: { organizationId: user.orgId, acceptedAt: null, expiresAt: { gt: new Date() } } });
        output.push({ resource: current, limit, count });
      }
      return output;
    });
    const reached = limits.find((entry) => entry.limit !== null && entry.count >= entry.limit);
    if (reached) throw new ForbiddenException({ code: 'PLAN_LIMIT_REACHED', message: `The organization has reached its ${reached.resource} limit` });
    return true;
  }
}
