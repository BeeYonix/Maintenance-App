import { type Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma.service';

const prisma = new PrismaService();
const roleUsers: { role: Role; email: string }[] = [
  { role: 'OWNER', email: 'owner@example.test' },
  { role: 'ADMIN', email: 'admin@example.test' },
  { role: 'SITE_MANAGER', email: 'manager@example.test' },
  { role: 'SUPERVISOR', email: 'supervisor@example.test' },
  { role: 'TECHNICIAN', email: 'technician@example.test' },
  { role: 'VIEWER', email: 'viewer@example.test' },
];

async function seed() {
  const passwordHash = await bcrypt.hash('ChangeThisPassword123!', 12);
  const users = new Map<string, string>();
  for (const entry of roleUsers) {
    const user = await prisma.user.upsert({ where: { email: entry.email }, update: {}, create: { email: entry.email, passwordHash, emailVerifiedAt: new Date() } });
    users.set(entry.role, user.id);
  }
  const free = await prisma.plan.upsert({ where: { name: 'Free' }, update: {}, create: { name: 'Free', features: {} } });
  for (const [orgIndex, orgInput] of [{ name: 'Northstar Manufacturing', slug: 'northstar-demo' }, { name: 'Orion Works', slug: 'orion-demo' }].entries()) {
    const org = await prisma.organization.upsert({ where: { slug: orgInput.slug }, update: {}, create: orgInput });
    await prisma.tenant(org.id, async (tx) => {
      const s1 = await tx.site.upsert({ where: { organizationId_code: { organizationId: org.id, code: 'PLANT-A' } }, update: {}, create: { organizationId: org.id, name: 'Plant A', code: 'PLANT-A' } });
      const s2 = await tx.site.upsert({ where: { organizationId_code: { organizationId: org.id, code: 'PLANT-B' } }, update: {}, create: { organizationId: org.id, name: 'Plant B', code: 'PLANT-B' } });
      const category = await tx.assetCategory.upsert({ where: { organizationId_code: { organizationId: org.id, code: 'MACHINE' } }, update: {}, create: { organizationId: org.id, name: 'Machine', code: 'MACHINE' } });
      for (const [site, name] of [[s1, 'Press 01'], [s2, 'Compressor 01']] as const) {
        if (!await tx.asset.findFirst({ where: { organizationId: org.id, siteId: site.id, name }, select: { id: true } })) {
          const id = randomUUID();
          await tx.asset.create({ data: { id, organizationId: org.id, siteId: site.id, name, categoryId: category.id, qrCodeValue: `maintenance://asset/${id}` } });
        }
      }
      await tx.organizationSettings.upsert({ where: { organizationId: org.id }, update: {}, create: { organizationId: org.id } });
      const roles: Role[] = orgIndex === 0 ? ['OWNER', 'ADMIN', 'SITE_MANAGER'] : ['OWNER', 'SUPERVISOR', 'TECHNICIAN', 'VIEWER'];
      for (const role of roles) {
        const member = await tx.membership.upsert({
          where: { organizationId_userId: { organizationId: org.id, userId: users.get(role)! } },
          update: {}, create: { organizationId: org.id, userId: users.get(role)!, role, allSites: role === 'OWNER' || role === 'ADMIN' },
        });
        if (!member.allSites) for (const site of [s1, s2]) await tx.membershipSite.upsert({ where: { membershipId_siteId: { membershipId: member.id, siteId: site.id } }, update: {}, create: { organizationId: org.id, membershipId: member.id, siteId: site.id } });
        if (role === 'OWNER') await tx.$executeRaw`UPDATE organizations SET billing_owner_membership_id = ${member.id}::uuid WHERE id = ${org.id}::uuid`;
      }
      await tx.subscription.upsert({ where: { organizationId: org.id }, update: {}, create: { organizationId: org.id, planId: free.id } });
    });
  }
}

seed().finally(() => prisma.$disconnect());
