import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Role } from '@prisma/client';
import { PrismaService } from './prisma.service';

@Injectable()
export class OwnersService {
  constructor(private readonly prisma: PrismaService) {}

  // Internal mutation for an approved owner change; public approval endpoints arrive in Phase 7.
  async changeRole(organizationId: string, membershipId: string, role: Role) {
    return this.prisma.tenant(organizationId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR UPDATE`;
      const member = await tx.membership.findFirst({ where: { id: membershipId, organizationId, active: true }, include: { sites: true } });
      if (!member) throw new NotFoundException();
      if (role === 'SITE_MANAGER' && (member.allSites || member.sites.length !== 1)) throw new ForbiddenException('Assign exactly one factory before making this user a factory head');
      if (member.role === 'OWNER' && role !== 'OWNER') {
        const owners = await tx.membership.count({ where: { organizationId, role: 'OWNER', active: true } });
        if (owners <= 1) throw new ForbiddenException({ code: 'LAST_OWNER', message: 'An active organization must retain at least one owner' });
      }
      return tx.membership.update({ where: { id: member.id }, data: { role } });
    });
  }
}
