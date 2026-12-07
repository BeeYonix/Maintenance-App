import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards, ForbiddenException, NotFoundException, BadRequestException, Injectable, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes, createHash } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { z } from 'zod';
import { siteSchema, roleSchema } from '@maintenance/shared';
import { PrismaService } from './prisma.service';
import { AccessGuard, CurrentUser, SiteAccessGuard } from './guards';
import type { Principal } from './guards';
import { EmailService } from './email.service';
import { PlanLimit, PlanLimitsGuard } from './plan-limits';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const inviteSchema = z.object({ email: z.string().email(), role: roleSchema, siteIds: z.array(z.string().uuid()).default([]) }).strict();
const acceptSchema = z.object({ token: z.string().min(32), name: z.string().trim().min(1).max(120), password: z.string().min(12).max(128) }).strict();

@Injectable()
export class SitesService {
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService) {}

  list(user: Principal) {
    return this.prisma.tenant(user.orgId, (tx) => tx.site.findMany({
      where: { organizationId: user.orgId, ...(user.allSites ? {} : { id: { in: user.siteIds } }) },
      orderBy: { name: 'asc' }, select: { id: true, name: true, code: true, createdAt: true },
    }));
  }

  create(user: Principal, input: unknown) {
    if (!['OWNER', 'ADMIN'].includes(user.role)) throw new ForbiddenException();
    const data = siteSchema.parse(input);
    return this.prisma.tenant(user.orgId, (tx) => tx.site.create({ data: { organizationId: user.orgId, name: data.name, code: data.code.toUpperCase() }, select: { id: true, name: true, code: true, createdAt: true } }));
  }

  async update(user: Principal, id: string, input: unknown) {
    if (!['OWNER', 'ADMIN'].includes(user.role)) throw new ForbiddenException();
    const data = siteSchema.partial().strict().refine((v) => Object.keys(v).length > 0).parse(input);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const found = await tx.site.findFirst({ where: { id, organizationId: user.orgId } });
      if (!found) throw new NotFoundException();
      return tx.site.update({ where: { id }, data: { ...data, code: data.code?.toUpperCase() }, select: { id: true, name: true, code: true, createdAt: true } });
    });
  }

  async remove(user: Principal, id: string) {
    if (!['OWNER', 'ADMIN'].includes(user.role)) throw new ForbiddenException();
    try {
      return await this.prisma.tenant(user.orgId, async (tx) => {
        const result = await tx.site.deleteMany({ where: { id, organizationId: user.orgId } });
        if (result.count === 0) throw new NotFoundException();
        return { deleted: true };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw new ConflictException('Delete site assets and tickets before deleting the site');
      throw error;
    }
  }

  async invite(user: Principal, input: unknown) {
    const data = inviteSchema.parse(input);
    if (!['OWNER', 'ADMIN'].includes(user.role)) throw new ForbiddenException();
    if (data.role === 'OWNER') throw new ConflictException({ code: 'APPROVAL_REQUIRED', message: 'Inviting an owner requires an approved request' });
    const siteIds = [...new Set(data.siteIds)];
    if (!user.allSites && siteIds.some((id) => !user.siteIds.includes(id))) throw new ForbiddenException();
    const invitation = await this.prisma.tenant(user.orgId, async (tx) => {
      const sites = await tx.site.count({ where: { organizationId: user.orgId, id: { in: siteIds } } });
      if (sites !== siteIds.length) throw new BadRequestException('One or more sites do not belong to this organization');
      const token = `${user.orgId}.${randomBytes(32).toString('base64url')}`;
      const row = await tx.invitation.create({ data: { organizationId: user.orgId, email: data.email.toLowerCase(), role: data.role, tokenHash: digest(token), siteIds, expiresAt: new Date(Date.now() + 168 * 3600000) } });
      return { row, token };
    });
    await this.email.send(data.email, 'You are invited to Maintenance Platform', `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/accept-invite?token=${invitation.token}`);
    return { invitationId: invitation.row.id, expiresAt: invitation.row.expiresAt };
  }

  async listInvitations(user: Principal) {
    if (!['OWNER', 'ADMIN'].includes(user.role)) throw new ForbiddenException();
    return this.prisma.tenant(user.orgId, (tx) => tx.invitation.findMany({
      where: { organizationId: user.orgId }, orderBy: { expiresAt: 'desc' },
      select: { id: true, email: true, role: true, siteIds: true, expiresAt: true, acceptedAt: true },
    }));
  }

  async acceptInvitation(input: unknown) {
    const data = acceptSchema.parse(input);
    const [orgId] = data.token.split('.', 2);
    if (!orgId || !z.string().uuid().safeParse(orgId).success) throw new BadRequestException({ code: 'INVALID_INVITATION', message: 'Invitation is invalid or expired' });
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_org', ${orgId}, true)`;
      const current = await tx.invitation.findUnique({ where: { tokenHash: digest(data.token) } });
      if (!current || current.acceptedAt || current.expiresAt <= new Date()) throw new BadRequestException({ code: 'INVALID_INVITATION', message: 'Invitation is invalid or already accepted' });
      let user = await tx.user.findUnique({ where: { email: current.email } });
      if (!user) user = await tx.user.create({ data: { name: data.name, email: current.email, passwordHash: await bcrypt.hash(data.password, 12), emailVerifiedAt: new Date() } });
      const result = await tx.membership.upsert({
          where: { organizationId_userId: { organizationId: current.organizationId, userId: user!.id } },
          create: { organizationId: current.organizationId, userId: user!.id, role: current.role, allSites: current.role === 'OWNER' || (current.role === 'ADMIN' && current.siteIds.length === 0) },
          update: { active: true, role: current.role, allSites: current.role === 'OWNER' || (current.role === 'ADMIN' && current.siteIds.length === 0) },
        });
      if (current.role !== 'OWNER') for (const siteId of current.siteIds) await tx.membershipSite.upsert({
          where: { membershipId_siteId: { membershipId: result.id, siteId } },
          create: { organizationId: current.organizationId, membershipId: result.id, siteId }, update: {},
        });
      if (current.role === 'OWNER') await tx.$executeRaw`UPDATE organizations SET billing_owner_membership_id = COALESCE(billing_owner_membership_id, ${result.id}::uuid) WHERE id = ${current.organizationId}::uuid`;
      const accepted = await tx.invitation.updateMany({ where: { id: current.id, acceptedAt: null, expiresAt: { gt: new Date() } }, data: { acceptedAt: new Date() } });
      if (accepted.count !== 1) throw new BadRequestException({ code: 'INVITATION_REUSED', message: 'Invitation has already been accepted' });
      return { membershipId: result.id };
    });
  }
}

@Controller('sites')
@UseGuards(AccessGuard, SiteAccessGuard, PlanLimitsGuard)
export class SitesController {
  constructor(private readonly sites: SitesService) {}
  @Get() list(@CurrentUser() user: Principal) { return this.sites.list(user); }
  @Post() @PlanLimit('sites') create(@CurrentUser() user: Principal, @Body() body: unknown) { return this.sites.create(user, body); }
  @Patch(':id') update(@CurrentUser() user: Principal, @Param('id') id: string, @Body() body: unknown) { return this.sites.update(user, id, body); }
  @Delete(':id') remove(@CurrentUser() user: Principal, @Param('id') id: string) { return this.sites.remove(user, id); }
}

@Controller('invitations')
export class InvitationsController {
  constructor(private readonly sites: SitesService) {}
  @Get() @UseGuards(AccessGuard) list(@CurrentUser() user: Principal) { return this.sites.listInvitations(user); }
  @Post() @UseGuards(AccessGuard, PlanLimitsGuard) @PlanLimit('users') create(@CurrentUser() user: Principal, @Body() body: unknown) { return this.sites.invite(user, body); }
  @Post('accept') accept(@Body() body: unknown) { return this.sites.acceptInvitation(body); }
}
