import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards, ForbiddenException, NotFoundException, BadRequestException, Injectable, ConflictException, ServiceUnavailableException } from '@nestjs/common';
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
import { WhatsAppService } from './whatsapp.service';
import { PhoneCodesService, normalizePhone } from './phone-codes';
import { JwtService } from '@nestjs/jwt';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const inviteSchema = z.object({ email: z.string().email().optional(), phone: z.string().optional(), role: roleSchema, siteIds: z.array(z.string().uuid()).default([]) }).strict().refine((value) => Boolean(value.email) !== Boolean(value.phone), 'Enter either an email or a WhatsApp phone number');
const acceptSchema = z.object({ token: z.string().min(32), name: z.string().trim().min(1).max(120), password: z.string().min(12).max(128) }).strict();
const phoneAcceptSchema = z.object({ token: z.string().min(32), name: z.string().trim().min(1).max(120), proof: z.string().min(32) }).strict();

@Injectable()
export class SitesService {
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService, private readonly whatsapp: WhatsAppService, private readonly codes: PhoneCodesService, private readonly jwt: JwtService) {}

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
        const assignedUsers = await tx.membershipSite.count({ where: { organizationId: user.orgId, siteId: id } });
        if (assignedUsers) throw new ConflictException('Remove user assignments from this site before deleting it');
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
    const phone = data.phone ? normalizePhone(data.phone) : null;
    if (!['OWNER', 'ADMIN', 'SITE_MANAGER'].includes(user.role)) throw new ForbiddenException();
    if (data.role === 'OWNER') throw new ConflictException({ code: 'APPROVAL_REQUIRED', message: 'Inviting an owner requires an approved request' });
    const siteIds = [...new Set(data.siteIds)];
    if (user.role === 'SITE_MANAGER' && (!['SUPERVISOR', 'TECHNICIAN'].includes(data.role) || user.allSites || user.siteIds.length !== 1 || siteIds.length !== 1 || siteIds[0] !== user.siteIds[0])) throw new ForbiddenException('Factory heads can invite supervisors and technicians only to their factory');
    if (data.role === 'SITE_MANAGER' && siteIds.length !== 1) throw new BadRequestException('Assign a factory head to exactly one factory');
    if (!user.allSites && siteIds.some((id) => !user.siteIds.includes(id))) throw new ForbiddenException();
    const invitation = await this.prisma.tenant(user.orgId, async (tx) => {
      const sites = await tx.site.count({ where: { organizationId: user.orgId, id: { in: siteIds } } });
      if (sites !== siteIds.length) throw new BadRequestException('One or more sites do not belong to this organization');
      const token = `${user.orgId}.${randomBytes(32).toString('base64url')}`;
      const row = await tx.invitation.create({ data: { organizationId: user.orgId, email: data.email?.toLowerCase() ?? `phone-${digest(phone!).slice(0,32)}@accounts.maintenance.invalid`, phone, role: data.role, tokenHash: digest(token), siteIds, expiresAt: new Date(Date.now() + 168 * 3600000) } });
      const organization = await tx.organization.findUniqueOrThrow({ where: { id: user.orgId }, select: { name: true } });
      const site = siteIds[0] ? await tx.site.findUnique({ where: { id: siteIds[0] }, select: { name: true } }) : null;
      return { row, token, organization, site };
    });
    try {
      if (phone) await this.whatsapp.sendInvitation(phone, invitation.organization.name, data.role, invitation.site?.name ?? 'All factories', `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/accept-invite?token=${invitation.token}`, user.orgId);
      else await this.email.send(data.email!, 'You are invited to Breakdown Buddy', `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/accept-invite?token=${invitation.token}`);
    } catch (error) {
      await this.prisma.tenant(user.orgId, (tx) => tx.invitation.delete({ where: { id: invitation.row.id } }));
      throw error;
    }
    return { invitationId: invitation.row.id, expiresAt: invitation.row.expiresAt };
  }

  async listInvitations(user: Principal) {
    if (!['OWNER', 'ADMIN', 'SITE_MANAGER'].includes(user.role)) throw new ForbiddenException();
    return this.prisma.tenant(user.orgId, (tx) => tx.invitation.findMany({
      where: { organizationId: user.orgId, ...(user.role === 'SITE_MANAGER' ? { role: { in: ['SUPERVISOR', 'TECHNICIAN'] as const }, siteIds: { has: user.siteIds[0] ?? '' } } : {}) }, orderBy: { expiresAt: 'desc' },
      select: { id: true, email: true, phone: true, role: true, siteIds: true, expiresAt: true, acceptedAt: true },
    }));
  }

  async resendPhoneInvitation(user: Principal, id: string) {
    if (!['OWNER', 'ADMIN', 'SITE_MANAGER'].includes(user.role)) throw new ForbiddenException();
    const previous = await this.prisma.tenant(user.orgId, (tx) => tx.invitation.findFirst({ where: { id, organizationId: user.orgId, phone: { not: null }, acceptedAt: null } }));
    if (!previous?.phone) throw new NotFoundException('WhatsApp invitation not found');
    if (previous.expiresAt.getTime() > Date.now() + 7 * 86400000 - 60000) throw new BadRequestException('Wait one minute before resending');
    const next = await this.invite(user, { phone: previous.phone, role: previous.role, siteIds: previous.siteIds });
    await this.prisma.tenant(user.orgId, (tx) => tx.invitation.update({ where: { id }, data: { expiresAt: new Date() } }));
    return next;
  }

  async acceptInvitation(input: unknown) {
    const data = acceptSchema.parse(input);
    const [orgId] = data.token.split('.', 2);
    if (!orgId || !z.string().uuid().safeParse(orgId).success) throw new BadRequestException({ code: 'INVALID_INVITATION', message: 'Invitation is invalid or expired' });
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_org', ${orgId}, true)`;
      const current = await tx.invitation.findUnique({ where: { tokenHash: digest(data.token) } });
      if (!current || current.phone || current.acceptedAt || current.expiresAt <= new Date()) throw new BadRequestException({ code: 'INVALID_INVITATION', message: 'Invitation is invalid or already accepted' });
      let user = await tx.user.findUnique({ where: { email: current.email } });
      if (!user) user = await tx.user.create({ data: { name: data.name, email: current.email, passwordHash: await bcrypt.hash(data.password, 12), emailVerifiedAt: new Date() } });
      if (await tx.membership.findUnique({ where: { organizationId_userId: { organizationId: current.organizationId, userId: user.id } } })) throw new ConflictException('This account already belongs to the organization');
      const result = await tx.membership.upsert({
          where: { organizationId_userId: { organizationId: current.organizationId, userId: user!.id } },
          create: { organizationId: current.organizationId, userId: user!.id, role: current.role, allSites: current.role === 'OWNER' || (current.role === 'ADMIN' && current.siteIds.length === 0) },
          update: { active: true, role: current.role, allSites: current.role === 'OWNER' || (current.role === 'ADMIN' && current.siteIds.length === 0) },
        });
      await tx.membershipSite.deleteMany({ where: { organizationId: current.organizationId, membershipId: result.id } });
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

  private async phoneInvitation(token: string) {
    const orgId = token.split('.', 1)[0];
    if (!z.string().uuid().safeParse(orgId).success) throw new BadRequestException('Invalid invitation');
    const invitation = await this.prisma.tenant(orgId!, (tx) => tx.invitation.findFirst({ where: { tokenHash: digest(token), organizationId: orgId, acceptedAt: null, expiresAt: { gt: new Date() }, phone: { not: null } }, include: { organization: { select: { name: true } } } }));
    if (!invitation?.phone) throw new BadRequestException('Invalid or expired invitation');
    return invitation;
  }

  async invitationDetails(token: string) {
    const orgId = token.split('.', 1)[0];
    if (!z.string().uuid().safeParse(orgId).success) throw new BadRequestException('Invalid invitation');
    const invitation = await this.prisma.tenant(orgId!, (tx) => tx.invitation.findFirst({ where: { tokenHash: digest(token), organizationId: orgId, acceptedAt: null, expiresAt: { gt: new Date() } }, include: { organization: { select: { name: true } } } }));
    if (!invitation) throw new BadRequestException('Invalid or expired invitation');
    const site = invitation.siteIds[0] ? await this.prisma.tenant(invitation.organizationId, (tx) => tx.site.findUnique({ where: { id: invitation.siteIds[0] }, select: { name: true } })) : null;
    return { organization: invitation.organization.name, role: invitation.role, factory: site?.name ?? 'All factories', channel: invitation.phone ? 'WHATSAPP' : 'EMAIL', phoneEnding: invitation.phone?.slice(-4) ?? null, email: invitation.phone ? null : invitation.email, expiresAt: invitation.expiresAt };
  }

  async requestPhoneInvitationCode(token: string) {
    const invitation = await this.phoneInvitation(token);
    return this.codes.issue(invitation.phone!, 'INVITE', invitation.id, invitation.organizationId);
  }

  async verifyPhoneInvitationCode(input: unknown) {
    const { token, code } = z.object({ token: z.string().min(32), code: z.string().regex(/^\d{6}$/) }).strict().parse(input);
    const invitation = await this.phoneInvitation(token);
    await this.codes.consume(invitation.phone!, 'INVITE', code, invitation.id);
    if (!process.env.JWT_ACCESS_SECRET) throw new ServiceUnavailableException('Phone verification is not configured');
    const proof = await this.jwt.signAsync({ purpose: 'accept-phone-invitation', invitationId: invitation.id, phone: invitation.phone }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: '10m' });
    return { proof, expiresInSeconds: 600 };
  }

  async acceptPhoneInvitation(input: unknown) {
    const data = phoneAcceptSchema.parse(input);
    const invitation = await this.phoneInvitation(data.token);
    if (!process.env.JWT_ACCESS_SECRET) throw new ServiceUnavailableException('Phone verification is not configured');
    let proof: { purpose: string; invitationId: string; phone: string };
    try { proof = await this.jwt.verifyAsync(data.proof, { secret: process.env.JWT_ACCESS_SECRET }); }
    catch { throw new BadRequestException('Phone verification has expired. Request a new code.'); }
    if (proof.purpose !== 'accept-phone-invitation' || proof.invitationId !== invitation.id || proof.phone !== invitation.phone) throw new BadRequestException('Phone verification does not match this invitation');
    const phone = invitation.phone!;
    return this.prisma.tenant(invitation.organizationId, async (tx) => {
      const current = await tx.invitation.findFirst({ where: { id: invitation.id, acceptedAt: null, expiresAt: { gt: new Date() } } });
      if (!current) throw new BadRequestException('Invitation has expired or was already accepted');
      let user = await tx.user.findFirst({ where: { phone } });
      if (!user) user = await tx.user.create({ data: { name: data.name, phone, phoneVerifiedAt: new Date(), email: current.email, passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 12), emailVerifiedAt: new Date() } });
      else if (!user.phoneVerifiedAt) await tx.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date() } });
      if (await tx.membership.findUnique({ where: { organizationId_userId: { organizationId: current.organizationId, userId: user.id } } })) throw new ConflictException('This phone already belongs to the organization');
      const member = await tx.membership.create({ data: { organizationId: current.organizationId, userId: user.id, role: current.role, allSites: current.role === 'OWNER' || current.role === 'ADMIN' && current.siteIds.length === 0 } });
      if (current.siteIds.length) await tx.membershipSite.createMany({ data: current.siteIds.map((siteId) => ({ organizationId: current.organizationId, membershipId: member.id, siteId })) });
      await tx.invitation.update({ where: { id: current.id }, data: { acceptedAt: new Date() } });
      return { accepted: true };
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
  @Post('details') details(@Body() body: { token: string }) { return this.sites.invitationDetails(body.token); }
  @Post('phone-code') phoneCode(@Body() body: { token: string }) { return this.sites.requestPhoneInvitationCode(body.token); }
  @Post('verify-phone-code') verifyPhoneCode(@Body() body: unknown) { return this.sites.verifyPhoneInvitationCode(body); }
  @Post('accept-phone') acceptPhone(@Body() body: unknown) { return this.sites.acceptPhoneInvitation(body); }
  @Post(':id/resend') @UseGuards(AccessGuard) resend(@CurrentUser() user: Principal, @Param('id') id: string) { return this.sites.resendPhoneInvitation(user, id); }
}
