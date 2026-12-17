import { Body, Controller, Get, Param, Patch, Query, UseGuards, ForbiddenException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { AccessGuard, CurrentUser, OwnerGuard } from './guards';
import type { Principal } from './guards';
import { PrismaService } from './prisma.service';

const phoneSchema = z.object({ phone: z.string().transform((value) => value.replace(/[\s().-]/g, '')).pipe(z.string().regex(/^\+?[1-9]\d{6,14}$/)).nullable() }).strict();

@Controller('users')
@UseGuards(AccessGuard)
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('technicians')
  async technicians(@CurrentUser() user: Principal, @Query('siteId') siteId: string) {
    if (!z.string().uuid().safeParse(siteId).success || (!user.allSites && !user.siteIds.includes(siteId))) throw new ForbiddenException();
    return this.prisma.tenant(user.orgId, (tx) => tx.membership.findMany({
      where: { organizationId: user.orgId, role: 'TECHNICIAN', active: true, OR: [{ allSites: true }, { sites: { some: { siteId } } }] },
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
