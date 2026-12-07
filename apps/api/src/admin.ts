import { Body, CanActivate, ConflictException, Controller, ExecutionContext, ForbiddenException, Get, Injectable, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, createHash } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from './prisma.service';
import { EmailService } from './email.service';

const ownerInviteSchema = z.object({ email: z.string().email().max(254) }).strict();
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string> }>();
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
    const secret = process.env.JWT_ACCESS_SECRET;
    const allowed = new Set((process.env.SUPER_ADMIN_EMAILS ?? '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean));
    if (!token || !secret || !allowed.size) throw new ForbiddenException();
    let claims: { sub?: string };
    try { claims = await this.jwt.verifyAsync(token, { secret }); }
    catch { throw new ForbiddenException(); }
    if (!claims.sub) throw new ForbiddenException();
    const user = await this.prisma.user.findUnique({ where: { id: claims.sub }, select: { email: true } });
    if (!user || !allowed.has(user.email.toLowerCase())) throw new ForbiddenException();
    return true;
  }
}

@Controller('admin/organizations')
@UseGuards(SuperAdminGuard)
export class SuperAdminController {
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService) {}

  @Get()
  async organizations() {
    const organizations = await this.prisma.organization.findMany({ orderBy: { createdAt: 'desc' }, select: { id: true, name: true, slug: true, active: true, createdAt: true } });
    const items = await Promise.all(organizations.map(async (organization) => {
      const usage = await this.prisma.tenant(organization.id, async (tx) => {
        const [subscription, sites, users, owners, assets, openTickets] = await Promise.all([
          tx.subscription.findUnique({ where: { organizationId: organization.id }, include: { plan: { select: { id: true, name: true, maxSites: true, maxOwners: true, maxUsers: true, maxAssets: true } } } }),
          tx.site.count({ where: { organizationId: organization.id } }),
          tx.membership.count({ where: { organizationId: organization.id, active: true } }),
          tx.membership.count({ where: { organizationId: organization.id, active: true, role: 'OWNER' } }),
          tx.asset.count({ where: { organizationId: organization.id } }),
          tx.ticket.count({ where: { organizationId: organization.id, status: { not: 'CLOSED' } } }),
        ]);
        return { plan: subscription?.plan ?? null, sites, users, owners, assets, openTickets };
      });
      return { ...organization, ...usage };
    }));
    return { items, freePlanLimitsEnabled: process.env.FREE_PLAN_LIMITS_ENABLED === 'true' };
  }

  @Post(':organizationId/bootstrap-owner')
  async bootstrapOwner(@Param('organizationId') organizationId: string, @Body() input: unknown) {
    const { email } = ownerInviteSchema.parse(input);
    const targetEmail = email.toLowerCase();
    const result = await this.prisma.tenant(organizationId, async (tx) => {
      const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { id: true, active: true } });
      if (!organization?.active) throw new NotFoundException('Active organization not found');
      const [ownerCount, pendingOwnerInvites] = await Promise.all([
        tx.membership.count({ where: { organizationId, role: 'OWNER', active: true } }),
        tx.invitation.count({ where: { organizationId, role: 'OWNER', acceptedAt: null, expiresAt: { gt: new Date() } } }),
      ]);
      if (ownerCount !== 1 || pendingOwnerInvites > 0) throw new ConflictException({ code: 'BOOTSTRAP_NOT_AVAILABLE', message: 'Platform bootstrap is only available to organizations with exactly one active owner and no pending owner invitations' });
      const [member, pending] = await Promise.all([
        tx.membership.findFirst({ where: { organizationId, active: true, user: { email: targetEmail } }, select: { id: true } }),
        tx.invitation.findFirst({ where: { organizationId, email: targetEmail, role: 'OWNER', acceptedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } }),
      ]);
      if (member || pending) throw new ConflictException('That person is already a member or has a pending owner invitation');
      const token = `${organizationId}.${randomBytes(32).toString('base64url')}`;
      const invite = await tx.invitation.create({ data: { organizationId, email: targetEmail, role: 'OWNER', tokenHash: digest(token), siteIds: [], expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } });
      await tx.auditLog.create({ data: { organizationId, action: 'super_admin.owner_bootstrap_invited', entityType: 'invitation', entityId: invite.id, details: { email: targetEmail } } });
      return { token, invite };
    });
    await this.email.send(targetEmail, 'You are invited to Maintenance Platform', `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/accept-invite?token=${result.token}`);
    return { invitationId: result.invite.id, expiresAt: result.invite.expiresAt };
  }
}
