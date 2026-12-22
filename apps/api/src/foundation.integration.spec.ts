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
import { PhoneCodesService } from './phone-codes';

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
if (url) process.env.DATABASE_URL = url;
const prisma = new PrismaService();
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const photo = { buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), size: 4, mimetype: 'image/jpeg' };
const orgs: string[] = [];

async function ticketFixture() {
  const org = await makeOrg('ticket-flow');
  const users = await Promise.all(['supervisor', 'tech-one', 'tech-two', 'outside-tech', 'next-supervisor', 'outside-supervisor'].map((name) => prisma.user.create({ data: { email: `${name}-${randomUUID()}@example.test`, passwordHash: 'unused' } })));
  const data = await prisma.tenant(org.id, async (tx) => {
    const siteA = await tx.site.create({ data: { organizationId: org.id, name: 'Plant A', code: 'PUNE' } });
    const siteB = await tx.site.create({ data: { organizationId: org.id, name: 'Plant B', code: 'MUM' } });
    await tx.organizationSettings.create({ data: { organizationId: org.id } });
    const supervisor = await tx.membership.create({ data: { organizationId: org.id, userId: users[0]!.id, role: 'SUPERVISOR' } });
    const techOne = await tx.membership.create({ data: { organizationId: org.id, userId: users[1]!.id, role: 'TECHNICIAN' } });
    const techTwo = await tx.membership.create({ data: { organizationId: org.id, userId: users[2]!.id, role: 'TECHNICIAN' } });
    const outsideTech = await tx.membership.create({ data: { organizationId: org.id, userId: users[3]!.id, role: 'TECHNICIAN' } });
    const nextSupervisor = await tx.membership.create({ data: { organizationId: org.id, userId: users[4]!.id, role: 'SUPERVISOR' } });
    const outsideSupervisor = await tx.membership.create({ data: { organizationId: org.id, userId: users[5]!.id, role: 'SUPERVISOR' } });
    await tx.membershipSite.createMany({ data: [
      { organizationId: org.id, membershipId: supervisor.id, siteId: siteA.id },
      { organizationId: org.id, membershipId: techOne.id, siteId: siteA.id },
      { organizationId: org.id, membershipId: techTwo.id, siteId: siteA.id },
      { organizationId: org.id, membershipId: outsideTech.id, siteId: siteB.id },
      { organizationId: org.id, membershipId: nextSupervisor.id, siteId: siteA.id },
      { organizationId: org.id, membershipId: outsideSupervisor.id, siteId: siteB.id },
    ] });
    const asset = await tx.asset.create({ data: { organizationId: org.id, siteId: siteA.id, name: 'Hydraulic Press', qrCodeValue: `maintenance://asset/${randomUUID()}` } });
    return { siteA, siteB, supervisor, nextSupervisor, outsideSupervisor, techOne, techTwo, outsideTech, asset };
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

  it('limits a factory head to staff invitations and assets in their factory', async () => {
    const org = await makeOrg('factory-head-scope');
    const { siteA, siteB, manager } = await prisma.tenant(org.id, async (tx) => {
      const siteA = await tx.site.create({ data: { organizationId: org.id, name: 'Plant A', code: 'PLANT-A' } });
      const siteB = await tx.site.create({ data: { organizationId: org.id, name: 'Plant B', code: 'PLANT-B' } });
      const account = await tx.user.create({ data: { email: `${randomUUID()}@example.test`, passwordHash: 'unused' } });
      const manager = await tx.membership.create({ data: { organizationId: org.id, userId: account.id, role: 'SITE_MANAGER' } });
      await tx.membershipSite.create({ data: { organizationId: org.id, membershipId: manager.id, siteId: siteA.id } });
      return { siteA, siteB, manager };
    });
    const principal = { orgId: org.id, membershipId: manager.id, role: 'SITE_MANAGER' as const, allSites: false, siteIds: [siteA.id], sub: manager.userId };
    const sites = new SitesService(prisma as never, { send: async () => undefined } as never, { sendInvitation: async () => undefined } as never, {} as never, new JwtService());
    const assets = new AssetsService(prisma as never);
    await expect(sites.invite(principal, { email: 'wrong@example.test', role: 'OWNER', siteIds: [siteA.id] })).rejects.toMatchObject({ status: 409 });
    await expect(sites.invite(principal, { email: 'wrong@example.test', role: 'ADMIN', siteIds: [siteA.id] })).rejects.toMatchObject({ status: 403 });
    await expect(sites.invite(principal, { email: 'wrong@example.test', role: 'TECHNICIAN', siteIds: [siteB.id] })).rejects.toMatchObject({ status: 403 });
    await expect(sites.invite(principal, { email: 'staff@example.test', role: 'TECHNICIAN', siteIds: [siteA.id] })).resolves.toHaveProperty('invitationId');
    await expect(assets.create(principal, { siteCode: siteB.code, name: 'Other plant machine' })).rejects.toMatchObject({ status: 404 });
    const ownAsset = await assets.create(principal, { siteCode: siteA.code, name: 'Own plant machine' });
    expect(ownAsset.name).toBe('Own plant machine');
    const otherAsset = await prisma.tenant(org.id, (tx) => tx.asset.create({ data: { organizationId: org.id, siteId: siteB.id, name: 'Other asset', qrCodeValue: `maintenance://asset/${randomUUID()}` } }));
    await expect(assets.get(principal, otherAsset.id)).rejects.toMatchObject({ status: 404 });
    await expect(assets.update(principal, otherAsset.id, { name: 'Changed' })).rejects.toMatchObject({ status: 404 });
    await expect(assets.remove(principal, otherAsset.id)).rejects.toMatchObject({ status: 404 });
  });

  it('sends a WhatsApp code without storing it in plaintext and consumes it once', async () => {
    process.env.PHONE_OTP_SECRET = 'test-phone-otp-secret-at-least-thirty-two-characters';
    const phone = `+919${String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, '0')}`;
    let delivered = '';
    const codes = new PhoneCodesService(prisma as never, { sendCode: async (_phone: string, code: string) => { delivered = code; } } as never);
    try {
      await expect(codes.issue(phone, 'LOGIN')).resolves.toMatchObject({ accepted: true });
      const record = await prisma.phoneCode.findFirstOrThrow({ where: { phone } });
      expect(record.codeHash).not.toContain(delivered);
      await expect(codes.consume(phone, 'LOGIN', delivered === '000000' ? '111111' : '000000')).rejects.toMatchObject({ status: 400 });
      await expect(codes.consume(phone, 'LOGIN', delivered)).resolves.toBe(phone);
      await expect(codes.consume(phone, 'LOGIN', delivered)).rejects.toMatchObject({ status: 400 });
    } finally { await prisma.phoneCode.deleteMany({ where: { phone } }); }
  });

  it('invites a technician by WhatsApp, verifies the phone, and permits phone sign-in', async () => {
    process.env.PHONE_OTP_SECRET = 'test-phone-otp-secret-at-least-thirty-two-characters';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-thirty-two-characters';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-thirty-two-characters';
    const org = await makeOrg('phone-invitation');
    const phone = `+918${String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, '0')}`;
    const site = await prisma.tenant(org.id, (tx) => tx.site.create({ data: { organizationId: org.id, name: 'Plant One', code: 'PLANT-1' } }));
    let inviteUrl = ''; let deliveredCode = '';
    const sender = { sendInvitation: async (_phone: string, _org: string, _role: string, _site: string, url: string) => { inviteUrl = url; }, sendCode: async (_phone: string, code: string) => { deliveredCode = code; } };
    const codes = new PhoneCodesService(prisma as never, sender as never);
    const invitations = new SitesService(prisma as never, new EmailService(), sender as never, codes, new JwtService());
    const principal = { orgId: org.id, membershipId: randomUUID(), role: 'OWNER' as const, allSites: true, siteIds: [], sub: randomUUID() };
    try {
      await invitations.invite(principal, { phone, role: 'TECHNICIAN', siteIds: [site.id] });
      const token = new URL(inviteUrl).searchParams.get('token')!;
      expect((await invitations.invitationDetails(token)).phoneEnding).toBe(phone.slice(-4));
      await invitations.requestPhoneInvitationCode(token);
      const verification = await invitations.verifyPhoneInvitationCode({ token, code: deliveredCode });
      await expect(invitations.acceptPhoneInvitation({ token, name: 'New Technician', proof: verification.proof })).resolves.toEqual({ accepted: true });
      await expect(invitations.acceptPhoneInvitation({ token, name: 'New Technician', proof: verification.proof })).rejects.toMatchObject({ status: 400 });
      const auth = new AuthService(prisma as never, new JwtService(), new EmailService(), codes);
      await auth.requestPhoneCode({ phone });
      const choice = await auth.verifyPhoneCode({ phone, code: deliveredCode });
      expect(choice.organizations).toMatchObject([{ role: 'TECHNICIAN', organizationId: org.id }]);
      await expect(auth.selectOrganization({ membershipId: choice.organizations[0]!.membershipId, selectionToken: choice.selectionToken })).resolves.toHaveProperty('accessToken');
    } finally { await prisma.phoneCode.deleteMany({ where: { phone } }); }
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
    const service = new SitesService(prisma as never, new EmailService(), {} as never, {} as never, new JwtService());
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
    const service = new AuthService(prisma as never, new JwtService(), new EmailService(), {} as never);
    const results = await Promise.allSettled([service.refresh({ refreshToken }), service.refresh({ refreshToken })]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
  });

  it('runs the valid ticket flow and increments site-prefixed ticket numbers', async () => {
    const fixture = await ticketFixture();
    const { service, data, org, principal } = fixture;
    const supervisor = principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id);
    const technician = principal(data.techOne.id, 'TECHNICIAN', data.siteA.id);
    const created = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Hydraulic pressure is leaking' }, photo);
    expect(created.ticketNo).toBe('PUNE-0001');
    expect(created.status).toBe('RAISED');
    await service.accept(technician as never, created.id);
    await service.diagnose(technician as never, created.id, { diagnosis: 'Seal has failed', etaMinutes: 30 });
    await service.reviseEta(technician as never, created.id, { etaMinutes: 45, reason: 'Replacement part arrived later than expected' });
    const resolved = await service.resolve(technician as never, created.id, { resolution: 'Replaced faulty component and tested operation' });
    expect(resolved.resolvedAt).toBeTruthy();
    const closed = await service.close(supervisor as never, created.id);
    expect(closed.status).toBe('CLOSED');
    expect(closed.resolvedAt).toEqual(resolved.resolvedAt);
    await expect(prisma.tenant(org.id, (tx) => tx.asset.findUnique({ where: { id: data.asset.id }, select: { status: true } }))).resolves.toEqual({ status: 'RUNNING' });
    const next = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Pressure still fluctuates' }, photo);
    expect(next.ticketNo).toBe('PUNE-0002');
  });

  it('ends downtime at technician resolution even when supervisor closes later', async () => {
    const { service, data, org, principal } = await ticketFixture();
    const supervisor = principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id);
    const technician = principal(data.techOne.id, 'TECHNICIAN', data.siteA.id);
    const ticket = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Pump stopped during production' }, photo);
    const brokenSince = new Date(Date.now() - 120 * 60_000);
    await prisma.tenant(org.id, (tx) => tx.ticket.update({ where: { id: ticket.id }, data: { brokenSince } }));
    await service.accept(technician as never, ticket.id);
    await service.diagnose(technician as never, ticket.id, { diagnosis: 'Pump motor failed', etaMinutes: 30 });
    const resolved = await service.resolve(technician as never, ticket.id, { resolution: 'Replaced faulty component and tested operation' });
    const closed = await service.close(supervisor as never, ticket.id);
    await prisma.tenant(org.id, (tx) => tx.ticket.update({ where: { id: ticket.id }, data: { closedAt: new Date(Date.now() + 60 * 60_000) } }));
    const ownerUser = await prisma.user.create({ data: { email: `owner-${randomUUID()}@example.test`, passwordHash: 'unused' } });
    const owner = await prisma.tenant(org.id, (tx) => tx.membership.create({ data: { organizationId: org.id, userId: ownerUser.id, role: 'OWNER', allSites: true } }));
    const second = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Pump stopped again' }, photo);
    const secondBrokenSince = new Date(Date.now() - 45 * 60_000);
    await prisma.tenant(org.id, (tx) => tx.ticket.update({ where: { id: second.id }, data: { brokenSince: secondBrokenSince } }));
    await service.accept(technician as never, second.id);
    await service.diagnose(technician as never, second.id, { diagnosis: 'Motor contactor failed', etaMinutes: 30 });
    const secondResolved = await service.resolve(technician as never, second.id, { resolution: 'Replaced faulty component and tested operation' });
    const report = await service.report({ orgId: org.id, membershipId: owner.id, role: 'OWNER', allSites: true, siteIds: [] } as never);
    expect(resolved.resolvedAt).toEqual(closed.resolvedAt);
    const firstDuration = (resolved.resolvedAt!.getTime() - brokenSince.getTime()) / 60000;
    const secondDuration = (secondResolved.resolvedAt!.getTime() - secondBrokenSince.getTime()) / 60000;
    expect(report.rows.find((row) => row.ticketNo === ticket.ticketNo)?.downtimeMinutes).toBe(Math.round(firstDuration));
    expect(report.totalDowntimeMinutes).toBe(Math.round(firstDuration + secondDuration));
    expect(report.averageDowntimeMinutes).toBe(Math.round((firstDuration + secondDuration) / 2));
    expect(report.rows.every((row) => row.machineTotalDowntimeMinutes === report.totalDowntimeMinutes && row.machineAverageDowntimeMinutes === report.averageDowntimeMinutes)).toBe(true);
  });

  it('allows exactly one of two technicians to accept a ticket', async () => {
    const { service, data, org, principal } = await ticketFixture();
    const ticket = await service.create(principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id) as never, { assetId: data.asset.id, description: 'Machine stopped unexpectedly' }, photo);
    const results = await Promise.allSettled([
      service.accept(principal(data.techOne.id, 'TECHNICIAN', data.siteA.id) as never, ticket.id),
      service.accept(principal(data.techTwo.id, 'TECHNICIAN', data.siteA.id) as never, ticket.id),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    await expect(prisma.tenant(org.id, (tx) => tx.ticket.count({ where: { id: ticket.id, status: 'ACCEPTED' } }))).resolves.toBe(1);
  });

  it('routes a selected ticket only to the chosen factory technician', async () => {
    const { service, data, principal } = await ticketFixture();
    const supervisor = principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id);
    const chosen = principal(data.techOne.id, 'TECHNICIAN', data.siteA.id);
    const other = principal(data.techTwo.id, 'TECHNICIAN', data.siteA.id);
    const ticket = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Mechanical fault at the spindle', technicianIds: [data.techOne.id] }, photo);
    expect((await service.list(chosen as never, {})).items.map((item) => item.id)).toContain(ticket.id);
    expect((await service.list(other as never, {})).items.map((item) => item.id)).not.toContain(ticket.id);
    await expect(service.accept(other as never, ticket.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.accept(chosen as never, ticket.id)).resolves.toMatchObject({ status: 'ACCEPTED' });
  });

  it('transfers an active ticket without restarting downtime', async () => {
    const { service, data, org, principal } = await ticketFixture();
    const supervisor = principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id);
    const first = principal(data.techOne.id, 'TECHNICIAN', data.siteA.id);
    const second = principal(data.techTwo.id, 'TECHNICIAN', data.siteA.id);
    const outside = principal(data.outsideTech.id, 'TECHNICIAN', data.siteB.id);
    const ticket = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Motor failed while running' }, photo);
    await service.accept(first as never, ticket.id);
    await service.diagnose(first as never, ticket.id, { diagnosis: 'Motor winding overheated', etaMinutes: 30 });
    await expect(service.transfer(first as never, ticket.id, { technicianId: data.outsideTech.id, reason: 'Need electrical specialist' })).rejects.toMatchObject({ status: 400 });
    await expect(service.transfer(outside as never, ticket.id, { technicianId: data.techTwo.id, reason: 'Need electrical specialist' })).rejects.toMatchObject({ status: 403 });
    const transferred = await service.transfer(first as never, ticket.id, { technicianId: data.techTwo.id, reason: 'Need electrical specialist' });
    expect(transferred).toMatchObject({ status: 'RAISED', assignedToMembershipId: null, targetTechnicianIds: [data.techTwo.id], brokenSince: ticket.brokenSince, etaAt: null });
    expect(new Date(transferred.acceptDeadlineAt).getTime()).toBeGreaterThan(new Date(ticket.acceptDeadlineAt).getTime());
    expect(transferred.events.at(-1)).toMatchObject({ type: 'TICKET_TRANSFERRED', details: { reason: 'Need electrical specialist', toTechnicianId: data.techTwo.id } });
    expect((await service.list(first as never, {})).items.map((item) => item.id)).not.toContain(ticket.id);
    expect((await service.list(second as never, {})).items.map((item) => item.id)).toContain(ticket.id);
    await expect(service.accept(first as never, ticket.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.accept(second as never, ticket.id)).resolves.toMatchObject({ status: 'ACCEPTED', brokenSince: ticket.brokenSince });
    await expect(prisma.tenant(org.id, (tx) => tx.asset.findUnique({ where: { id: data.asset.id }, select: { status: true } }))).resolves.toEqual({ status: 'BROKEN' });
  });

  it('hands an unresolved ticket to the next unit supervisor without changing repair timing', async () => {
    const { service, data, principal } = await ticketFixture();
    const outgoing = principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id);
    const incoming = principal(data.nextSupervisor.id, 'SUPERVISOR', data.siteA.id);
    const technician = principal(data.techOne.id, 'TECHNICIAN', data.siteA.id);
    const ticket = await service.create(outgoing as never, { assetId: data.asset.id, description: 'Press stopped during production' }, photo);
    await service.accept(technician as never, ticket.id);
    await service.diagnose(technician as never, ticket.id, { diagnosis: 'Pressure valve failed', etaMinutes: 30 });
    await expect(service.handoffSupervisor(outgoing as never, ticket.id, { supervisorId: data.outsideSupervisor.id })).rejects.toMatchObject({ status: 400 });
    const handedOver = await service.handoffSupervisor(outgoing as never, ticket.id, { supervisorId: data.nextSupervisor.id, note: 'Please verify after the repair' });
    expect(handedOver).toMatchObject({ status: 'REPAIR_IN_PROGRESS', responsibleSupervisorMembershipId: data.nextSupervisor.id, brokenSince: ticket.brokenSince, acceptedAt: expect.any(Date), etaAt: expect.any(Date) });
    expect(handedOver.events.at(-1)).toMatchObject({ type: 'SUPERVISOR_HANDOFF', details: { toSupervisorId: data.nextSupervisor.id } });
    expect((await service.list(outgoing as never, {})).items.map((item) => item.id)).not.toContain(ticket.id);
    expect((await service.list(incoming as never, {})).items.map((item) => item.id)).toContain(ticket.id);
    await expect(service.handoffSupervisor(outgoing as never, ticket.id, { supervisorId: data.nextSupervisor.id })).rejects.toMatchObject({ status: 403 });
    await service.resolve(technician as never, ticket.id, { resolution: 'Replaced pressure valve and tested operation' });
    await expect(service.close(outgoing as never, ticket.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.close(incoming as never, ticket.id)).resolves.toMatchObject({ status: 'CLOSED', responsibleSupervisorMembershipId: data.nextSupervisor.id });
  });

  it('rejects duplicate open tickets and denies technicians outside the ticket site', async () => {
    const { service, data, principal } = await ticketFixture();
    const supervisor = principal(data.supervisor.id, 'SUPERVISOR', data.siteA.id);
    const ticket = await service.create(supervisor as never, { assetId: data.asset.id, description: 'Bearing noise during operation' }, photo);
    await expect(service.create(supervisor as never, { assetId: data.asset.id, description: 'Second report for the same breakdown' }, photo)).rejects.toMatchObject({ status: 409 });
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
