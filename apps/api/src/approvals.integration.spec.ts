import { randomUUID } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { SuperAdminController } from './admin';
import { ApprovalsService } from './approvals';
import { PrismaService } from './prisma.service';

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
if (url) process.env.DATABASE_URL = url;
const prisma = new PrismaService();
const organizations: string[] = [];
const users: string[] = [];
const plans: string[] = [];
const mailer = { send: jest.fn().mockResolvedValue(undefined) };
const service = new ApprovalsService(prisma, mailer as never);
const superAdmin = new SuperAdminController(prisma, mailer as never);
const password = 'fresh-approval-password';

async function fixture(ownerCount = 3, threshold = 1) {
  const organization = await prisma.organization.create({ data: { name: 'Approvals test', slug: `approvals-${randomUUID()}` } });
  organizations.push(organization.id);
  const passwordHash = await bcrypt.hash(password, 4);
  const ownerUsers = await Promise.all(Array.from({ length: ownerCount }, (_, index) => prisma.user.create({ data: { email: `approval-${index}-${randomUUID()}@example.test`, passwordHash } })));
  users.push(...ownerUsers.map((user) => user.id));
  const memberships = await prisma.tenant(organization.id, async (tx) => {
    await tx.organizationSettings.create({ data: { organizationId: organization.id, ownerApprovalThreshold: threshold } });
    return Promise.all(ownerUsers.map((user) => tx.membership.create({ data: { organizationId: organization.id, userId: user.id, role: 'OWNER', allSites: true } })));
  });
  const principal = (index: number) => ({ sub: ownerUsers[index]!.id, orgId: organization.id, membershipId: memberships[index]!.id, role: 'OWNER' as const, allSites: true, siteIds: [] });
  return { organization, ownerUsers, memberships, principal };
}

suite('Phase 7 approvals integration', () => {
  beforeAll(async () => { await prisma.$connect(); });
  afterEach(async () => {
    for (const organizationId of organizations.splice(0)) {
      await prisma.tenant(organizationId, async (tx) => {
        await tx.approvalVote.deleteMany({ where: { organizationId } });
        await tx.approvalRequest.deleteMany({ where: { organizationId } });
      });
      await prisma.organization.update({ where: { id: organizationId }, data: { active: false } });
      await prisma.organization.delete({ where: { id: organizationId } });
    }
    if (users.length) await prisma.user.deleteMany({ where: { id: { in: users.splice(0) } } });
    if (plans.length) await prisma.plan.deleteMany({ where: { id: { in: plans.splice(0) } } });
  });
  afterAll(async () => { await prisma.$disconnect(); });

  it('requires fresh password reauthentication and rejects requester self-approval', async () => {
    const f = await fixture();
    const request = await service.create(f.principal(0), { type: 'CHANGE_BILLING', payload: { billingContactEmail: 'billing@example.test' } });
    await expect(service.vote(f.principal(0), request.id, { approved: true, password })).rejects.toMatchObject({ response: { code: 'SELF_APPROVAL' } });
    await expect(service.vote(f.principal(1), request.id, { approved: true, password: 'wrong-password' })).rejects.toMatchObject({ response: { code: 'FRESH_AUTH_REQUIRED' } });
    await expect(service.vote(f.principal(1), request.id, { approved: true, password })).resolves.toEqual({ status: 'EXECUTED' });
    await expect(prisma.organization.findUnique({ where: { id: f.organization.id }, select: { billingContactEmail: true } })).resolves.toEqual({ billingContactEmail: 'billing@example.test' });
  });

  it('waits for the configured approval threshold before executing', async () => {
    const f = await fixture(4, 2);
    const request = await service.create(f.principal(0), { type: 'CHANGE_BILLING', payload: { billingContactEmail: 'finance@example.test' } });
    expect(request.requiredVotes).toBe(2);
    await expect(service.vote(f.principal(1), request.id, { approved: true, password })).resolves.toEqual({ status: 'PENDING' });
    await expect(service.vote(f.principal(2), request.id, { approved: true, password })).resolves.toEqual({ status: 'EXECUTED' });
  });

  it('serializes concurrent votes so only one threshold-crossing vote executes', async () => {
    const f = await fixture();
    const request = await service.create(f.principal(0), { type: 'CHANGE_BILLING', payload: { billingContactEmail: 'accounts@example.test' } });
    const results = await Promise.allSettled([
      service.vote(f.principal(1), request.id, { approved: true, password }),
      service.vote(f.principal(2), request.id, { approved: true, password }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    await expect(prisma.tenant(f.organization.id, (tx) => tx.approvalRequest.findUnique({ where: { id: request.id }, select: { status: true } }))).resolves.toEqual({ status: 'EXECUTED' });
    await expect(prisma.tenant(f.organization.id, (tx) => tx.approvalVote.count({ where: { requestId: request.id } }))).resolves.toBe(1);
  });

  it('expires overdue requests and records requester revocation', async () => {
    const f = await fixture();
    const expired = await service.create(f.principal(0), { type: 'CHANGE_BILLING', payload: { billingContactEmail: 'expired@example.test' } });
    await prisma.tenant(f.organization.id, (tx) => tx.approvalRequest.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } }));
    await expect(service.vote(f.principal(1), expired.id, { approved: true, password })).rejects.toMatchObject({ status: 410 });
    const revoked = await service.create(f.principal(0), { type: 'CHANGE_BILLING', payload: { billingContactEmail: 'revoked@example.test' } });
    await expect(service.revoke(f.principal(0), revoked.id)).resolves.toEqual({ status: 'REVOKED' });
  });

  it('does not allow a sole owner to start an approval path with no independent approver', async () => {
    const f = await fixture(1);
    await expect(service.create(f.principal(0), { type: 'DELETE_ORG', payload: {} })).rejects.toMatchObject({ response: { code: 'INSUFFICIENT_APPROVERS' } });
  });

  it('executes owner removal without allowing the organization to lose its final owner', async () => {
    const f = await fixture(2);
    const request = await service.create(f.principal(0), { type: 'REMOVE_OWNER', payload: { membershipId: f.memberships[1]!.id } });
    await expect(service.vote(f.principal(1), request.id, { approved: true, password })).resolves.toEqual({ status: 'EXECUTED' });
    await expect(prisma.tenant(f.organization.id, (tx) => tx.membership.count({ where: { organizationId: f.organization.id, active: true, role: 'OWNER' } }))).resolves.toBe(1);
  });

  it('creates an owner invitation after an independent owner approves it', async () => {
    const f = await fixture(2);
    const request = await service.create(f.principal(0), { type: 'ADD_OWNER', payload: { email: 'new-owner@example.test' } });
    await expect(service.vote(f.principal(1), request.id, { approved: true, password })).resolves.toEqual({ status: 'EXECUTED' });
    const invite = await prisma.tenant(f.organization.id, (tx) => tx.invitation.findFirst({ where: { organizationId: f.organization.id, email: 'new-owner@example.test' }, select: { role: true, acceptedAt: true } }));
    expect(invite).toEqual({ role: 'OWNER', acceptedAt: null });
    expect(mailer.send).toHaveBeenCalledTimes(1);
  });

  it('executes approved plan changes and organization deactivation', async () => {
    const f = await fixture(2);
    const currentPlan = await prisma.plan.create({ data: { name: `Current-${randomUUID()}`, features: {} } });
    const nextPlan = await prisma.plan.create({ data: { name: `Next-${randomUUID()}`, features: {} } });
    plans.push(currentPlan.id, nextPlan.id);
    await prisma.tenant(f.organization.id, (tx) => tx.subscription.create({ data: { organizationId: f.organization.id, planId: currentPlan.id } }));
    const planRequest = await service.create(f.principal(0), { type: 'CHANGE_PLAN', payload: { planId: nextPlan.id } });
    await service.vote(f.principal(1), planRequest.id, { approved: true, password });
    await expect(prisma.tenant(f.organization.id, (tx) => tx.subscription.findUnique({ where: { organizationId: f.organization.id }, select: { planId: true } }))).resolves.toEqual({ planId: nextPlan.id });
    const deleteRequest = await service.create(f.principal(0), { type: 'DELETE_ORG', payload: {} });
    await service.vote(f.principal(1), deleteRequest.id, { approved: true, password });
    await expect(prisma.organization.findUnique({ where: { id: f.organization.id }, select: { active: true } })).resolves.toEqual({ active: false });
  });

  it('enforces default Free plan owner limits only when the feature flag is enabled', async () => {
    const f = await fixture(2);
    const free = await prisma.plan.upsert({ where: { name: 'Free' }, update: {}, create: { name: 'Free', features: {} } });
    await prisma.tenant(f.organization.id, (tx) => tx.subscription.create({ data: { organizationId: f.organization.id, planId: free.id } }));
    const previousFlag = process.env.FREE_PLAN_LIMITS_ENABLED;
    process.env.FREE_PLAN_LIMITS_ENABLED = 'true';
    try {
      await expect(service.create(f.principal(0), { type: 'ADD_OWNER', payload: { email: 'limited-owner@example.test' } })).rejects.toMatchObject({ response: { code: 'PLAN_LIMIT_REACHED' } });
    } finally {
      if (previousFlag === undefined) delete process.env.FREE_PLAN_LIMITS_ENABLED;
      else process.env.FREE_PLAN_LIMITS_ENABLED = previousFlag;
    }
  });

  it('allows platform support to bootstrap exactly one second owner', async () => {
    const f = await fixture(1);
    await expect(superAdmin.bootstrapOwner(f.organization.id, { email: 'bootstrap-owner@example.test' })).resolves.toMatchObject({ invitationId: expect.any(String) });
    await expect(superAdmin.bootstrapOwner(f.organization.id, { email: 'another-owner@example.test' })).rejects.toMatchObject({ response: { code: 'BOOTSTRAP_NOT_AVAILABLE' } });
  });
});
