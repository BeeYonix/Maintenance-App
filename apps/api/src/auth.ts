import { Body, Controller, HttpCode, Injectable, Post, UnauthorizedException, BadRequestException, Get, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { z } from 'zod';
import { loginSchema, registerOrganizationSchema } from '@maintenance/shared';
import { PrismaService } from './prisma.service';
import { EmailService } from './email.service';
import { AccessGuard, CurrentUser } from './guards';
import type { Principal } from './guards';
import { PhoneCodesService, normalizePhone } from './phone-codes';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const opaqueToken = () => randomBytes(32).toString('base64url');
const selectSchema = z.object({ membershipId: z.string().uuid(), selectionToken: z.string().min(32) }).strict();
const refreshSchema = z.object({ refreshToken: z.string().min(32) }).strict();
const emailSchema = z.object({ email: z.string().email() }).strict();
const resetSchema = z.object({ token: z.string().min(32), password: z.string().min(12).max(128) }).strict();

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService, private readonly email: EmailService, private readonly codes: PhoneCodesService) {}

  private async organizationChoices(userId: string) {
    const eligible = await this.prisma.asUser(userId, (tx) => tx.membership.findMany({ where: { userId, active: true }, include: { organization: { select: { id: true, name: true, active: true } } } }));
    if (!process.env.JWT_ACCESS_SECRET) throw new Error('JWT_ACCESS_SECRET is not configured');
    const memberships = eligible.filter((m) => m.organization.active).map((m) => ({ membershipId: m.id, organizationId: m.organizationId }));
    const selectionToken = await this.jwt.signAsync({ sub: userId, purpose: 'select-organization', memberships }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: '5m' });
    return { selectionToken, organizations: eligible.filter((m) => m.organization.active).map((m) => ({ membershipId: m.id, organizationId: m.organizationId, organizationName: m.organization.name, role: m.role })) };
  }

  private async tokens(userId: string, membershipId: string, orgId: string, role: 'OWNER' | 'ADMIN' | 'SITE_MANAGER' | 'SUPERVISOR' | 'TECHNICIAN' | 'VIEWER', allSites: boolean, siteIds: string[]) {
    if (!process.env.JWT_ACCESS_SECRET || !process.env.JWT_REFRESH_SECRET) throw new Error('JWT secrets are not configured');
    const accessToken = await this.jwt.signAsync({ sub: userId, membershipId, orgId, role, allSites, siteIds }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: '15m' });
    const refreshToken = await this.jwt.signAsync({ sub: userId, membershipId, purpose: 'refresh', jti: randomBytes(16).toString('hex') }, { secret: process.env.JWT_REFRESH_SECRET, expiresIn: '30d' });
    await this.prisma.refreshToken.create({ data: { userId, membershipId, tokenHash: digest(refreshToken), expiresAt: new Date(Date.now() + 30 * 86400000) } });
    return { accessToken, refreshToken };
  }

  async register(input: unknown) {
    const data = registerOrganizationSchema.parse(input);
    const skipEmailVerification = process.env.OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION === 'true';
    if (!skipEmailVerification) await this.email.ensureAvailable();
    const email = data.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      // Recover a signup that created an owner before its verification email failed.
      if (skipEmailVerification && !existing.emailVerifiedAt && await bcrypt.compare(data.password, existing.passwordHash)) {
        const membership = await this.prisma.asUser(existing.id, (tx) => tx.membership.findFirst({ where: { userId: existing.id, role: 'OWNER', organization: { name: data.organizationName } } }));
        if (membership) {
          await this.prisma.user.update({ where: { id: existing.id }, data: { emailVerifiedAt: new Date() } });
          return { userId: existing.id, organizationId: membership.organizationId, membershipId: membership.id, verificationRequired: false };
        }
      }
      throw new BadRequestException({ code: 'EMAIL_IN_USE', message: 'Email is already registered' });
    }
    const passwordHash = await bcrypt.hash(data.password, 12);
    const slugBase = data.organizationName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'org';
    const slug = `${slugBase}-${randomBytes(3).toString('hex')}`;
    const orgId = randomUUID();
    const raw = skipEmailVerification ? null : opaqueToken();
    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { name: data.name, email, passwordHash, ...(skipEmailVerification ? { emailVerifiedAt: new Date() } : {}) } });
      await tx.$executeRaw`SELECT set_config('app.current_org', ${orgId}, true)`;
      const org = await tx.organization.create({ data: { id: orgId, name: data.organizationName, slug } });
      const row = await tx.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'OWNER', allSites: true } });
      await tx.organizationSettings.create({ data: { organizationId: org.id } });
      const plan = await tx.plan.upsert({ where: { name: 'Free' }, create: { name: 'Free', features: {} }, update: {} });
      await tx.subscription.create({ data: { organizationId: org.id, planId: plan.id } });
      await tx.$executeRaw`UPDATE organizations SET billing_owner_membership_id = ${row.id}::uuid WHERE id = ${org.id}::uuid`;
      if (raw) {
        await tx.verificationToken.create({ data: { userId: user.id, tokenHash: digest(raw), expiresAt: new Date(Date.now() + 86400000) } });
        await this.email.send(email, 'Verify your email', `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/verify?token=${raw}`);
      }
      return { user, membership: row };
    });
    return { userId: created.user.id, organizationId: orgId, membershipId: created.membership.id, verificationRequired: !skipEmailVerification };
  }

  async login(input: unknown) {
    const { email, password } = loginSchema.parse(input);
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
    if (!user.emailVerifiedAt) throw new UnauthorizedException({ code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email before signing in' });
    return this.organizationChoices(user.id);
  }

  async requestPhoneCode(input: unknown) {
    const { phone: raw } = z.object({ phone: z.string() }).strict().parse(input);
    const phone = normalizePhone(raw);
    const user = await this.prisma.user.findFirst({ where: { phone, phoneVerifiedAt: { not: null } } });
    if (!user) return { accepted: true, expiresInSeconds: 300 };
    const membership = await this.prisma.asUser(user.id, (tx) => tx.membership.findFirst({ where: { userId: user.id, active: true, organization: { active: true } }, select: { id: true, organizationId: true } }));
    if (!membership) return { accepted: true, expiresInSeconds: 300 };
    return this.codes.issue(phone, 'LOGIN', undefined, membership.organizationId);
  }

  async verifyPhoneCode(input: unknown) {
    const { phone: raw, code } = z.object({ phone: z.string(), code: z.string().regex(/^\d{6}$/) }).strict().parse(input);
    const phone = await this.codes.consume(raw, 'LOGIN', code);
    const user = await this.prisma.user.findFirst({ where: { phone, phoneVerifiedAt: { not: null } } });
    if (!user) throw new UnauthorizedException('Phone account not found');
    return this.organizationChoices(user.id);
  }

  async selectOrganization(input: unknown) {
    const { membershipId, selectionToken } = selectSchema.parse(input);
    if (!process.env.JWT_ACCESS_SECRET) throw new Error('JWT_ACCESS_SECRET is not configured');
    let selection: { sub: string; purpose: string; memberships?: { membershipId: string; organizationId: string }[] };
    try { selection = await this.jwt.verifyAsync(selectionToken, { secret: process.env.JWT_ACCESS_SECRET }); }
    catch { throw new UnauthorizedException(); }
    const authorized = selection.purpose === 'select-organization' && selection.memberships?.find((m) => m.membershipId === membershipId);
    if (!authorized) throw new UnauthorizedException();
    const member = await this.prisma.tenant(authorized.organizationId, (tx) => tx.membership.findFirst({ where: { id: membershipId, userId: selection.sub, active: true }, include: { organization: true, sites: { select: { siteId: true } } } }));
    if (!member?.organization.active) throw new UnauthorizedException();
    return this.tokens(member.userId, member.id, member.organizationId, member.role, member.allSites, member.sites.map((site) => site.siteId));
  }

  async refresh(input: unknown) {
    const { refreshToken } = refreshSchema.parse(input);
    if (!process.env.JWT_REFRESH_SECRET) throw new Error('JWT_REFRESH_SECRET is not configured');
    let claims: { sub: string; membershipId: string; purpose: string };
    try { claims = await this.jwt.verifyAsync(refreshToken, { secret: process.env.JWT_REFRESH_SECRET }); }
    catch { throw new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is invalid or expired' }); }
    if (claims.purpose !== 'refresh') throw new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is invalid or expired' });
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: digest(refreshToken) } });
    if (!stored || stored.userId !== claims.sub || stored.membershipId !== claims.membershipId || stored.revokedAt || stored.expiresAt <= new Date()) throw new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is invalid or expired' });
    const nextToken = await this.jwt.signAsync({ sub: stored.userId, membershipId: stored.membershipId, purpose: 'refresh', jti: randomBytes(16).toString('hex') }, { secret: process.env.JWT_REFRESH_SECRET, expiresIn: '30d' });
    const rotated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.refreshToken.updateMany({ where: { id: stored.id, revokedAt: null, expiresAt: { gt: new Date() } }, data: { revokedAt: new Date() } });
      if (changed.count !== 1) return false;
      await tx.refreshToken.create({ data: { userId: stored.userId, membershipId: stored.membershipId, tokenHash: digest(nextToken), expiresAt: new Date(Date.now() + 30 * 86400000) } });
      return true;
    });
    if (!rotated) throw new UnauthorizedException({ code: 'REFRESH_TOKEN_REUSED', message: 'Refresh token has already been rotated' });
    const row = await this.prisma.asUser(stored.userId, (tx) => tx.membership.findFirst({ where: { id: stored.membershipId, userId: stored.userId, active: true, organization: { active: true } } }));
    if (!row) throw new UnauthorizedException();
    const membership = await this.prisma.tenant(row.organizationId, (tx) => tx.membership.findUnique({ where: { id: row.id }, include: { sites: true } }));
    if (!membership) throw new UnauthorizedException();
    if (!process.env.JWT_ACCESS_SECRET) throw new Error('JWT_ACCESS_SECRET is not configured');
    const accessToken = await this.jwt.signAsync({ sub: stored.userId, membershipId: membership.id, orgId: membership.organizationId, role: membership.role, allSites: membership.allSites, siteIds: membership.sites.map((site) => site.siteId) }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: '15m' });
    return { accessToken, refreshToken: nextToken };
  }

  async forgotPassword(input: unknown) {
    const { email } = emailSchema.parse(input);
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (user) {
      const token = opaqueToken();
      await this.prisma.user.update({ where: { id: user.id }, data: { resetTokenHash: digest(token), resetExpiresAt: new Date(Date.now() + 3600000) } });
      await this.email.send(user.email, 'Reset your password', `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/reset-password?token=${token}`);
    }
    return { accepted: true };
  }

  async resetPassword(input: unknown) {
    const { token, password } = resetSchema.parse(input);
    const user = await this.prisma.user.findFirst({ where: { resetTokenHash: digest(token), resetExpiresAt: { gt: new Date() } } });
    if (!user) throw new BadRequestException({ code: 'INVALID_RESET_TOKEN', message: 'Reset token is invalid or expired' });
    const passwordHash = await bcrypt.hash(password, 12);
    await this.prisma.$transaction(async (tx) => {
      const used = await tx.user.updateMany({ where: { id: user.id, resetTokenHash: digest(token), resetExpiresAt: { gt: new Date() } }, data: { passwordHash, resetTokenHash: null, resetExpiresAt: null } });
      if (used.count !== 1) throw new BadRequestException({ code: 'INVALID_RESET_TOKEN', message: 'Reset token is invalid or expired' });
      await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    return { updated: true };
  }

  async verifyEmail(input: unknown) {
    const { token } = z.object({ token: z.string().min(32) }).strict().parse(input);
    const record = await this.prisma.verificationToken.findUnique({ where: { tokenHash: digest(token) } });
    if (!record || record.expiresAt <= new Date()) throw new BadRequestException({ code: 'INVALID_VERIFICATION_TOKEN', message: 'Verification token is invalid or expired' });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } }),
      this.prisma.verificationToken.delete({ where: { id: record.id } }),
    ]);
    return { verified: true };
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Get('me') @UseGuards(AccessGuard) me(@CurrentUser() user: Principal) { return user; }
  @Post('register-organization') register(@Body() body: unknown) { return this.auth.register(body); }
  @Post('login') @HttpCode(200) login(@Body() body: unknown) { return this.auth.login(body); }
  @Post('phone-code') @HttpCode(200) phoneCode(@Body() body: unknown) { return this.auth.requestPhoneCode(body); }
  @Post('phone-verify') @HttpCode(200) phoneVerify(@Body() body: unknown) { return this.auth.verifyPhoneCode(body); }
  @Post('select-organization') selectOrganization(@Body() body: unknown) { return this.auth.selectOrganization(body); }
  @Post('refresh') @HttpCode(200) refresh(@Body() body: unknown) { return this.auth.refresh(body); }
  @Post('forgot-password') @HttpCode(200) forgotPassword(@Body() body: unknown) { return this.auth.forgotPassword(body); }
  @Post('reset-password') resetPassword(@Body() body: unknown) { return this.auth.resetPassword(body); }
  @Post('verify-email') verifyEmail(@Body() body: unknown) { return this.auth.verifyEmail(body); }
}
