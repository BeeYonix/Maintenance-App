import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards, ForbiddenException, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { z } from 'zod';
import { AccessGuard, CurrentUser, OwnerGuard } from './guards';
import type { Principal } from './guards';
import { PlanLimit, PlanLimitsGuard } from './plan-limits';
import { PrismaService } from './prisma.service';

const phoneSchema = z.object({ phone: z.string().transform((value) => value.replace(/[\s().-]/g, '')).pipe(z.string().regex(/^\+?[1-9]\d{6,14}$/)).nullable() }).strict();
const createStaffSchema = z.object({ name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(254), password: z.string().min(12).max(128), role: z.enum(['SITE_MANAGER', 'SUPERVISOR', 'TECHNICIAN']), siteIds: z.array(z.string().uuid()).length(1) }).strict();
const resetStaffPasswordSchema = z.object({ password: z.string().min(12).max(128) }).strict();

@Controller('users')
@UseGuards(AccessGuard)
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('staff')
  @PlanLimit('users')
  @UseGuards(PlanLimitsGuard)
  async createStaff(@CurrentUser() principal: Principal, @Body() input: unknown) {
    if (!['OWNER', 'SITE_MANAGER'].includes(principal.role)) throw new ForbiddenException();
    const data = createStaffSchema.parse(input);
    if (principal.role === 'SITE_MANAGER' && (data.role === 'SITE_MANAGER' || !principal.siteIds.includes(data.siteIds[0]!))) throw new ForbiddenException('Unit heads can only add supervisors and technicians to their unit');
    const email = data.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) throw new ConflictException('This email already has an account');
    const passwordHash = await bcrypt.hash(data.password, 12);
    return this.prisma.tenant(principal.orgId, async (tx) => {
      const site = await tx.site.findFirst({ where: { id: data.siteIds[0], organizationId: principal.orgId }, select: { id: true } });
      if (!site) throw new BadRequestException('Choose a valid unit');
      const user = await tx.user.create({ data: { name: data.name, email, passwordHash, emailVerifiedAt: new Date() } });
      const membership = await tx.membership.create({ data: { organizationId: principal.orgId, userId: user.id, role: data.role, sites: { create: [{ organizationId: principal.orgId, siteId: site.id }] } }, select: { id: true, role: true } });
      return { id: membership.id, email, role: membership.role };
    });
  }

  @Get('technicians')
  async technicians(@CurrentUser() user: Principal, @Query('siteId') siteId: string) {
    if (!z.string().uuid().safeParse(siteId).success || (!user.allSites && !user.siteIds.includes(siteId))) throw new ForbiddenException();
    return this.prisma.tenant(user.orgId, (tx) => tx.membership.findMany({
      where: { organizationId: user.orgId, role: 'TECHNICIAN', active: true, OR: [{ allSites: true }, { sites: { some: { siteId } } }] },
      select: { id: true, user: { select: { name: true, email: true } }, _count: { select: { assignedTickets: { where: { status: { in: ['ACCEPTED', 'REPAIR_IN_PROGRESS'] } } } } } }, orderBy: { user: { email: 'asc' } },
    }));
  }

  @Get('supervisors')
  async supervisors(@CurrentUser() user: Principal, @Query('siteId') siteId: string) {
    if (user.role !== 'SUPERVISOR' || !z.string().uuid().safeParse(siteId).success || (!user.allSites && !user.siteIds.includes(siteId))) throw new ForbiddenException();
    return this.prisma.tenant(user.orgId, (tx) => tx.membership.findMany({
      where: { organizationId: user.orgId, role: 'SUPERVISOR', active: true, OR: [{ allSites: true }, { sites: { some: { siteId } } }] },
      select: { id: true, user: { select: { name: true, email: true } } }, orderBy: { user: { email: 'asc' } },
    }));
  }

  @Get()
  async list(@CurrentUser() user: Principal) {
    if (!['OWNER', 'ADMIN', 'SITE_MANAGER'].includes(user.role)) throw new ForbiddenException();
    return this.prisma.tenant(user.orgId, (tx) => tx.membership.findMany({
      where: {
        organizationId: user.orgId,
        ...(user.allSites ? {} : { sites: { some: { siteId: { in: user.siteIds } } } }),
      },
      orderBy: [{ role: 'asc' }, { user: { email: 'asc' } }],
      select: {
        id: true, role: true, active: true, allSites: true,
        user: { select: { id: true, name: true, email: true, phone: true, emailVerifiedAt: true } },
        sites: { select: { site: { select: { id: true, name: true, code: true } } } },
      },
    }));
  }

  @Patch(':membershipId/phone')
  @UseGuards(OwnerGuard)
  async updatePhone(@CurrentUser() user: Principal, @Param('membershipId') membershipId: string, @Body() input: unknown) {
    const { phone } = phoneSchema.parse(input);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const membership = await tx.membership.findFirst({ where: { id: membershipId, organizationId: user.orgId, role: { in: ['TECHNICIAN', 'SUPERVISOR'] } }, select: { userId: true } });
      if (!membership) throw new NotFoundException('Technician or supervisor not found');
      return tx.user.update({ where: { id: membership.userId }, data: { phone, phoneVerifiedAt: null }, select: { phone: true } });
    });
  }

  @Patch(':membershipId/password')
  async resetStaffPassword(@CurrentUser() principal: Principal, @Param('membershipId') membershipId: string, @Body() input: unknown) {
    if (!['OWNER', 'SITE_MANAGER'].includes(principal.role)) throw new ForbiddenException();
    if (!z.string().uuid().safeParse(membershipId).success) throw new BadRequestException('Invalid user');
    const { password } = resetStaffPasswordSchema.parse(input);
    const passwordHash = await bcrypt.hash(password, 12);
    return this.prisma.tenant(principal.orgId, async (tx) => {
      const member = await tx.membership.findFirst({ where: { id: membershipId, organizationId: principal.orgId, active: true }, include: { sites: { select: { siteId: true } } } });
      if (!member) throw new NotFoundException('User not found');
      if (!['SITE_MANAGER', 'SUPERVISOR', 'TECHNICIAN'].includes(member.role)) throw new ForbiddenException('This account cannot be reset here');
      if (principal.role === 'SITE_MANAGER' && (member.role === 'SITE_MANAGER' || member.allSites || member.sites.length !== 1 || member.sites[0]?.siteId !== principal.siteIds[0])) throw new ForbiddenException('Unit heads can only reset their own staff');
      await tx.user.update({ where: { id: member.userId }, data: { passwordHash } });
      await tx.refreshToken.updateMany({ where: { userId: member.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      return { updated: true };
    });
  }

  @Delete(':membershipId')
  async deactivate(@CurrentUser() user: Principal, @Param('membershipId') membershipId: string) {
    if (!z.string().uuid().safeParse(membershipId).success) throw new BadRequestException('Invalid user');
    if (!['OWNER', 'SITE_MANAGER'].includes(user.role)) throw new ForbiddenException();
    return this.prisma.tenant(user.orgId, async (tx) => {
      const member = await tx.membership.findFirst({ where: { id: membershipId, organizationId: user.orgId }, include: { sites: { select: { siteId: true } } } });
      if (!member) throw new NotFoundException('User not found');
      if (!member.active) throw new ConflictException('This user has already been removed');
      if (member.role === 'OWNER') throw new ForbiddenException('Owner removal requires approval from another owner');
      if (user.role === 'SITE_MANAGER' && (!['SUPERVISOR', 'TECHNICIAN'].includes(member.role) || member.allSites || member.sites.length !== 1 || member.sites[0]?.siteId !== user.siteIds[0])) throw new ForbiddenException('Factory heads can only remove supervisors and technicians from their factory');
      const openTickets = await tx.ticket.count({ where: { organizationId: user.orgId, status: { not: 'CLOSED' }, OR: [{ raisedByMembershipId: membershipId }, { assignedToMembershipId: membershipId }, { targetTechnicianIds: { has: membershipId } }] } });
      if (openTickets) throw new ConflictException('This user has an open ticket. Close or transfer it before removing them.');
      await tx.membership.update({ where: { id: membershipId }, data: { active: false } });
      await tx.refreshToken.updateMany({ where: { membershipId, revokedAt: null }, data: { revokedAt: new Date() } });
      return { removed: true };
    });
  }

  @Get('owners')
  @UseGuards(OwnerGuard)
  async owners(@CurrentUser() user: Principal) {
    return this.prisma.tenant(user.orgId, (tx) => tx.membership.findMany({
      where: { organizationId: user.orgId, role: 'OWNER', active: true },
      orderBy: { user: { email: 'asc' } },
      select: { id: true, role: true, user: { select: { name: true, email: true } } },
    }));
  }
}
