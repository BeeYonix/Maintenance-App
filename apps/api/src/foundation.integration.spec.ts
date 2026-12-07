import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth';
import { SitesService } from './sites';
import { EmailService } from './email.service';
import { PrismaService } from './prisma.service';
import { OwnersService } from './owners.service';
import { AssetsService } from './assets';
import { TicketsService } from './tickets';
import { NotificationService } from './notification.service';

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
if (url) process.env.DATABASE_URL = url;
const prisma = new PrismaService();
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const orgs: string[] = [];

async function ticketFixture() {
  const org = await makeOrg('ticket-flow');
  const users = await Promise.all(['supervisor', 'tech-one', 'tech-two', 'outside-tech'].map((name) => prisma.user.create({ data: { email: `${name}-${randomUUID()}@example.test`, passwordHash: 'unused' } })));
  const data = await prisma.tenant(org.id, async (tx) => {
    const siteA = await tx.site.create({ data: { organizationId: org.id, name: 'Plant A', code: 'PUNE' } });
    const siteB = await tx.site.create({ data: { organizationId: org.id, name: 'Plant B', code: 'MUM' } });
    await tx.organizationSettings.create({ data: { organizationId: org.id } });
    const supervisor = await tx.membership.create({ data: { organizationId: org.id, userId: users[0]!.id, role: 'SUPERVISOR' } });
    const techOne = await tx.membership.create({ data: { organizationId: org.id, userId: users[1]!.id, role: 'TECHNICIAN' } });
    const techTwo = await tx.membership.create({ data: { organizationId: org.id, userId: users[2]!.id, role: 'TECHNICIAN' } });
    const outsideTech = await tx.membership.create({ data: { organizationId: org.id, userId: users[3]!.id, role: 'TECHNICIAN' } });
    await tx.membershipSite.createMany({ data: [
      { organizationId: org.id, membershipId: supervisor.id, siteId: siteA.id },
      { organizationId: org.id, membershipId: techOne.id, siteId: siteA.id },
      { organizationId: org.id, membershipId: techTwo.id, siteId: siteA.id },
      { organizationId: org.id, membershipId: outsideTech.id, siteId: siteB.id },
    ] });
    const asset = await tx.asset.create({ data: { organizationId: org.id, siteId: siteA.id, name: 'Hydraulic Press', qrCodeValue: `maintenance://asset/${randomUUID()}` } });
    return { siteA, siteB, supervisor, techOne, techTwo, outsideTech, asset };
  });
  const storage = { upload: async () => undefined, remove: async () => undefined, readUrl: async () => '' };
  const service = new TicketsService(prisma as never, storage as never, createNotificationService());
  const principal = (membershipId: string, role: 'SUPERVISOR' | 'TECHNICIAN', siteId: string) => ({ orgId: org.id, membershipId, role, allSites: false, siteIds: [siteId] });
  return { service, data, org, principal };
}

function createNotificationService() {
  const gateway = { publishMany: () => undefined, publish: () => undefined };
  const queue = { queue: { add: async () => undefined, getJob: async () => undefined } };
  return new NotificationService(prisma as never, new EmailService(), gateway as never, queue as never);
}

async function makeOrg(slug: string) {
  const org = await prisma.organization.create({ data: { name: slug, slug: `${slug}-${randomUUID()}` } });
  orgs.push(org.id);
  return org;
}

suite('Phase 1 foundation integration', () => {
  beforeAll(async () => { await prisma.$connect(); });
  afterEach(async () => {
    for (const orgId of orgs.splice(0)) {
      await prisma.organization.update({ where: { id: orgId }, data: { active: false } });
      await prisma.organization.delete({ where: { id: orgId } });
    }
  });
  afterAll(async () => { await prisma.$disconnect(); });

  it('isolates tenant rows in PostgreSQL even when the query has no organization filter', async () => {
    const [a, b] = await Promise.all([makeOrg('rls-a'), makeOrg('rls-b')]);
    await prisma.tenant(a.id, (tx) => tx.site.create({ data: { organizationId: a.id, name: 'Only A', code: 'ONLY-A' } }));
    await prisma.tenant(b.id, (tx) => tx.site.create({ data: { organizationId: b.id, name: 'Only B', code: 'ONLY-B' } }));
    await expect(prisma.tenant(a.id, (tx) => tx.site.findMany({ select: { name: true } }))).resolves.toEqual([{ name: 'Only A' }]);
  });

  it('lists assets only from sites assigned to the current membership', async () => {
    const org = await makeOrg('asset-site-scope');
    const user = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'unused' } });
    const { siteA, membership } = await prisma.tenant(org.id, async (tx) => {
      const siteA = await tx.site.create({ data: { organizationId: org.id, name: 'Site A', code: 'SITE-A' } });
      const siteB = await tx.site.create({ data: { organizationId: org.id, name: 'Site B', code: 'SITE-B' } });
      const membership = await tx.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'SITE_MANAGER' } });
      await tx.membershipSite.create({ data: { organizationId: org.id, membershipId: membership.id, siteId: siteA.id } });
      await tx.asset.create({ data: { organizationId: org.id, siteId: siteA.id, name: 'Visible', qrCodeValue: `maintenance://asset/${randomUUID()}` } });
      await tx.asset.create({ data: { organizationId: org.id, siteId: siteB.id, name: 'Hidden', qrCodeValue: `maintenance://asset/${randomUUID()}` } });
      return { siteA, membership };
    });
    const service = new AssetsService(prisma as never);
    const assets = await service.list({ orgId: org.id, membershipId: membership.id, allSites: false, siteIds: [siteA.id] } as never, {});
    expect(assets.map((asset) => asset.name)).toEqual(['Visible']);
  });

  it('serializes concurrent owner removals and preserves one owner', async () => {
    const org = await makeOrg('last-owner');
    const users = await Promise.all(['one', 'two'].map((name) => prisma.user.create({ data: { email: `${name}-${randomUUID()}@example.test`, passwordHash: 'unused' } })));
    const members = await prisma.tenant(org.id, async (tx) => Promise.all(users.map((user) => tx.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'OWNER', allSites: true } }))));
    const owners = new OwnersService(prisma as never);
    await Promise.allSettled(members.map((member) => owners.changeRole(org.id, member.id, 'ADMIN')));
    await expect(prisma.tenant(org.id, (tx) => tx.membership.count({ where: { role: 'OWNER', active: true } }))).resolves.toBe(1);
  });

  it('rejects an expired invitation', async () => {
    const org = await makeOrg('expired-invite');
    const token = `${org.id}.${randomBytes(32).toString('base64url')}`;
    await prisma.tenant(org.id, (tx) => tx.invitation.create({ data: { organizationId: org.id, email: 'expire@example.test', role: 'TECHNICIAN', tokenHash: hash(token), expiresAt: new Date(Date.now() - 1000) } }));
    const service = new SitesService(prisma as never, new EmailService());
    await expect(service.acceptInvitation({ token, name: 'Expired', password: 'Correct-Horse-Battery-1!' })).rejects.toMatchObject({ status: 400 });
  });

  it('rotates a refresh token exactly once when requests race', async () => {
    const org = await makeOrg('refresh-rotation');
    const user = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'unused' } });
    const member = await prisma.tenant(org.id, (tx) => tx.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'OWNER', allSites: true } }));
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-thirty-two-characters-long';
    const refreshToken = await new JwtService().signAsync({ sub: user.id, membershipId: member.id, purpose: 'refresh', jti: randomUUID() }, { secret: process.env.JWT_REFRESH_SECRET, expiresIn: '1d' });
    await prisma.refreshToken.create({ data: { userId: user.id, membershipId: member.id, tokenHash: hash(refreshToken), expiresAt: new Date(Date.now() + 60000) } });
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-thirty-two-characters-long';
    const service = new AuthService(prisma as never, new JwtService(), new EmailService());
    const results = await Promise.allSettled([service.refresh({ refreshToken }), service.refresh({ refreshToken })]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
  });

  it('runs the valid ticket flow and increments site-prefixed ticket numbers', async () => {
    const fixture = await ticketFixture();
    const { service, data, org, principal } = fixture;
    const supervisor = principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id);
    const technician = principal(data.techOne.id, 'TECHNICIAN', data.siteA.id);
    const created = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Hydraulic pressure is leaking' });
    expect(created.ticketNo).toBe('PUNE-0001');
    expect(created.status).toBe('RAISED');
    await service.accept(technician as never, created.id);
    await service.diagnose(technician as never, created.id, { diagnosis: 'Seal has failed', etaMinutes: 30 });
    await service.reviseEta(technician as never, created.id, { etaMinutes: 45 });
    await service.resolve(technician as never, created.id);
    const closed = await service.close(supervisor as never, created.id);
    expect(closed.status).toBe('CLOSED');
    await expect(prisma.tenant(org.id, (tx) => tx.asset.findUnique({ where: { id: data.asset.id }, select: { status: true } }))).resolves.toEqual({ status: 'RUNNING' });
    const next = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Pressure still fluctuates' });
    expect(next.ticketNo).toBe('PUNE-0002');
  });

  it('allows exactly one of two technicians to accept a ticket', async () => {
    const { service, data, org, principal } = await ticketFixture();
    const ticket = await service.create(principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id) as never, { assetId: data.asset.id, description: 'Machine stopped unexpectedly' });
    const results = await Promise.allSettled([
      service.accept(principal(data.techOne.id, 'TECHNICIAN', data.siteA.id) as never, ticket.id),
      service.accept(principal(data.techTwo.id, 'TECHNICIAN', data.siteA.id) as never, ticket.id),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    await expect(prisma.tenant(org.id, (tx) => tx.ticket.count({ where: { id: ticket.id, status: 'ACCEPTED' } }))).resolves.toBe(1);
  });

  it('rejects duplicate open tickets and denies technicians outside the ticket site', async () => {
    const { service, data, principal } = await ticketFixture();
    const supervisor = principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id);
    const ticket = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Bearing noise during operation' });
    await expect(service.create(supervisor as never, { assetId: data.asset.id, description: 'Second report for the same breakdown' })).rejects.toMatchObject({ status: 409 });
    const outsideSite = principal(data.outsideTech.id, 'TECHNICIAN', data.siteB.id);
    await expect(service.accept(outsideSite as never, ticket.id)).rejects.toMatchObject({ status: 403 });
  });

  it('shares a critical alert acknowledgement across owners when two owners race', async () => {
    const org = await makeOrg('shared-alert-ack');
    const users = await Promise.all(['owner-a', 'owner-b'].map((name) => prisma.user.create({ data: { email: `${name}-${randomUUID()}@example.test`, passwordHash: 'unused' } })));
    const { owners, site } = await prisma.tenant(org.id, async (tx) => {
      const owners = await Promise.all(users.map((user) => tx.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'OWNER', allSites: true } })));
      const site = await tx.site.create({ data: { organizationId: org.id, name: 'Plant', code: 'PLANT' } });
      await tx.notification.createMany({ data: owners.map((owner) => ({ organizationId: org.id, membershipId: owner.id, siteId: site.id, groupKey: 'escalated-ticket', event: 'ticket.escalated', priority: 'CRITICAL', title: 'Unaccepted ticket', body: 'Ticket has passed its acceptance deadline' })) });
      return { owners, site };
    });
    const gateway = { publishMany: jest.fn(), publish: jest.fn() };
    const queue = { queue: { add: async () => undefined, getJob: async () => undefined } };
    const service = new NotificationService(prisma as never, new EmailService(), gateway as never, queue as never);
    const principals = owners.map((owner) => ({ orgId: org.id, membershipId: owner.id, role: 'OWNER', allSites: true, siteIds: [site.id] }));
    const notifications = await prisma.tenant(org.id, (tx) => tx.notification.findMany({ where: { groupKey: 'escalated-ticket' }, select: { id: true, membershipId: true } }));

    await Promise.all(owners.map((owner, index) => service.acknowledge(principals[index] as never, notifications.find((row) => row.membershipId === owner.id)!.id)));

    const acknowledged = await prisma.tenant(org.id, (tx) => tx.notification.findMany({ where: { groupKey: 'escalated-ticket' }, select: { acknowledgedAt: true, acknowledgedByMembershipId: true } }));
    expect(acknowledged).toHaveLength(2);
    expect(acknowledged.every((row) => row.acknowledgedAt && row.acknowledgedByMembershipId === acknowledged[0]!.acknowledgedByMembershipId)).toBe(true);
    expect(gateway.publishMany.mock.calls.map((call) => call[2].changed).filter(Boolean)).toHaveLength(1);
  });

  it('isolates notification and device-token rows across organizations', async () => {
    const [orgA, orgB] = await Promise.all([makeOrg('notification-rls-a'), makeOrg('notification-rls-b')]);
    for (const [org, label] of [[orgA, 'a'], [orgB, 'b']] as const) {
      const user = await prisma.user.create({ data: { email: `${label}-${randomUUID()}@example.test`, passwordHash: 'unused' } });
      const member = await prisma.tenant(org.id, (tx) => tx.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'OWNER', allSites: true } }));
      await prisma.tenant(org.id, async (tx) => {
        await tx.notification.create({ data: { organizationId: org.id, membershipId: member.id, groupKey: `test-${label}`, event: 'ticket.created', title: 'Test', body: 'Test' } });
        await tx.deviceToken.create({ data: { organizationId: org.id, membershipId: member.id, expoPushToken: `ExpoPushToken[${randomUUID()}]`, platform: 'ios' } });
      });
    }
    await expect(prisma.tenant(orgA.id, async (tx) => ({
      notifications: await tx.notification.findMany({ select: { organizationId: true } }),
      tokens: await tx.deviceToken.findMany({ select: { organizationId: true } }),
    }))).resolves.toEqual({ notifications: [{ organizationId: orgA.id }], tokens: [{ organizationId: orgA.id }] });
  });
});
