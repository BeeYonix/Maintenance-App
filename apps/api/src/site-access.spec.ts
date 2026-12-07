import { ForbiddenException } from '@nestjs/common';
import { SiteAccessGuard } from './guards';

function context(user: object, siteId = '11111111-1111-4111-8111-111111111111') {
  return { switchToHttp: () => ({ getRequest: () => ({ user, params: { id: siteId } }) }) } as never;
}

describe('SiteAccessGuard', () => {
  it('denies a site that is outside the membership scope', async () => {
    const prisma = { tenant: jest.fn(async () => null) };
    const guard = new SiteAccessGuard(prisma as never);
    await expect(guard.canActivate(context({ orgId: 'org', membershipId: 'member', allSites: false } as never))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows an assigned site after checking current membership access', async () => {
    const prisma = { tenant: jest.fn(async (_org: string, work: (tx: object) => unknown) => work({ membershipSite: { findFirst: async () => ({ siteId: '11111111-1111-4111-8111-111111111111' }) } })) };
    const guard = new SiteAccessGuard(prisma as never);
    await expect(guard.canActivate(context({ orgId: 'org', membershipId: 'member', allSites: false } as never))).resolves.toBe(true);
  });
});
