import { Body, ConflictException, Controller, ForbiddenException, Get, GoneException, Injectable, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { ApprovalStatus, ApprovalType, Prisma, Role } from '@prisma/client';
import { randomBytes, createHash } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { z } from 'zod';
import { AccessGuard, CurrentUser, OwnerGuard } from './guards';
import type { Principal } from './guards';
import { PrismaService } from './prisma.service';
import { EmailService } from './email.service';
import { freePlanLimits } from './plan-limits';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const createSchema = z.object({ type: z.nativeEnum(ApprovalType), payload: z.unknown() }).strict();
const voteSchema = z.object({ approved: z.boolean(), password: z.string().min(1).max(128) }).strict();
const addOwnerSchema = z.object({ email: z.string().email().max(254) }).strict();
const removeOwnerSchema = z.object({ membershipId: z.string().uuid() }).strict();
const demoteOwnerSchema = z.object({ membershipId: z.string().uuid(), role: z.nativeEnum(Role).refine((role) => role !== 'OWNER'), siteIds: z.array(z.string().uuid()).default([]) }).strict();
const changePlanSchema = z.object({ planId: z.string().uuid() }).strict();
const changeBillingSchema = z.object({ billingContactEmail: z.string().email().max(254).nullable() }).strict();
const EXPIRY_MS = 48 * 60 * 60 * 1000;
const FRESH_AUTH_MS = 5 * 60 * 1000;

type ExecutedInvite = { email: string; token: string };

function payloadFor(type: ApprovalType, input: unknown): Prisma.InputJsonObject {
  switch (type) {
    case 'ADD_OWNER': return addOwnerSchema.parse(input) as Prisma.InputJsonObject;
    case 'DELETE_ORG': return z.object({}).strict().parse(input) as Prisma.InputJsonObject;
    case 'REMOVE_OWNER': return removeOwnerSchema.parse(input) as Prisma.InputJsonObject;
    case 'DEMOTE_OWNER': return demoteOwnerSchema.parse(input) as Prisma.InputJsonObject;
    case 'CHANGE_PLAN': return changePlanSchema.parse(input) as Prisma.InputJsonObject;
    case 'CHANGE_BILLING': return changeBillingSchema.parse(input) as Prisma.InputJsonObject;
  }
}

@Injectable()
export class ApprovalsService {
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService) {}

  async create(user: Principal, input: unknown) {
    if (user.role !== 'OWNER') throw new ForbiddenException();
    const data = createSchema.parse(input);
    const payload = payloadFor(data.type, data.payload);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const settings = await tx.organizationSettings.findUnique({ where: { organizationId: user.orgId } });
      const requiredVotes = Math.max(1, settings?.ownerApprovalThreshold ?? 1);
      const owners = await tx.membership.count({ where: { organizationId: user.orgId, role: 'OWNER', active: true } });
      if (owners - 1 < requiredVotes) throw new ConflictException({ code: 'INSUFFICIENT_APPROVERS', message: 'Add another active owner before requesting this change' });
      await this.validateRequest(tx, user.orgId, data.type, payload);
      const row = await tx.approvalRequest.create({ data: { organizationId: user.orgId, requesterMembershipId: user.membershipId, type: data.type, payload, requiredVotes, expiresAt: new Date(Date.now() + EXPIRY_MS) } });
      await tx.auditLog.create({ data: { organizationId: user.orgId, actorMembershipId: user.membershipId, action: 'approval.requested', entityType: 'approval_request', entityId: row.id, details: { type: data.type, requiredVotes } } });
      return row;
    });
  }

  async list(user: Principal) {
    if (user.role !== 'OWNER') throw new ForbiddenException();
    return this.prisma.tenant(user.orgId, async (tx) => {
      await tx.approvalRequest.updateMany({ where: { organizationId: user.orgId, status: 'PENDING', expiresAt: { lte: new Date() } }, data: { status: 'EXPIRED' } });
      const requests = await tx.approvalRequest.findMany({ where: { organizationId: user.orgId }, orderBy: { createdAt: 'desc' }, take: 100 });
      if (!requests.length) return [];
      const ids = requests.map((request) => request.id);
      const memberIds = [...new Set([...requests.map((request) => request.requesterMembershipId)])];
      const [votes, members] = await Promise.all([
        tx.approvalVote.findMany({ where: { organizationId: user.orgId, requestId: { in: ids } }, orderBy: { createdAt: 'asc' } }),
        tx.membership.findMany({ where: { organizationId: user.orgId, id: { in: memberIds } }, select: { id: true, user: { select: { name: true, email: true } } } }),
      ]);
      const voters = [...new Set(votes.map((vote) => vote.membershipId).filter((id) => !memberIds.includes(id)))];
      const voterMembers = voters.length ? await tx.membership.findMany({ where: { organizationId: user.orgId, id: { in: voters } }, select: { id: true, user: { select: { name: true, email: true } } } }) : [];
      const allMembers = new Map([...members, ...voterMembers].map((member) => [member.id, member.user]));
      return requests.map((request) => ({
        ...request,
        requester: allMembers.get(request.requesterMembershipId) ?? null,
        votes: votes.filter((vote) => vote.requestId === request.id).map((vote) => ({ ...vote, voter: allMembers.get(vote.membershipId) ?? null })),
      }));
    });
  }

  async revoke(user: Principal, requestId: string) {
    if (user.role !== 'OWNER') throw new ForbiddenException();
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM approval_requests WHERE organization_id = ${user.orgId}::uuid AND id = ${requestId}::uuid FOR UPDATE`;
      if (!locked.length) throw new NotFoundException();
      const request = await tx.approvalRequest.findFirst({ where: { id: requestId, organizationId: user.orgId } });
      if (!request) throw new NotFoundException();
      if (request.requesterMembershipId !== user.membershipId) throw new ForbiddenException('Only the requester may revoke this request');
      if (request.status !== 'PENDING') throw new ConflictException('Only pending requests can be revoked');
      const status: ApprovalStatus = request.expiresAt <= new Date() ? 'EXPIRED' : 'REVOKED';
      await tx.approvalRequest.update({ where: { id: request.id }, data: { status } });
      await tx.auditLog.create({ data: { organizationId: user.orgId, actorMembershipId: user.membershipId, action: `approval.${status.toLowerCase()}`, entityType: 'approval_request', entityId: request.id, details: {} } });
      return status;
    });
    if (result === 'EXPIRED') throw new GoneException({ code: 'APPROVAL_EXPIRED', message: 'This request expired' });
    return { status: result };
  }

  async vote(user: Principal, requestId: string, input: unknown) {
    if (user.role !== 'OWNER') throw new ForbiddenException();
    const data = voteSchema.parse(input);
    const account = await this.prisma.user.findUnique({ where: { id: user.sub }, select: { passwordHash: true } });
    if (!account || !(await bcrypt.compare(data.password, account.passwordHash))) throw new ForbiddenException({ code: 'FRESH_AUTH_REQUIRED', message: 'Enter your current password to approve or reject this request' });

    const result = await this.prisma.tenant(user.orgId, async (tx): Promise<{ status: ApprovalStatus; invite?: ExecutedInvite }> => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM approval_requests WHERE organization_id = ${user.orgId}::uuid AND id = ${requestId}::uuid FOR UPDATE`;
      if (!locked.length) throw new NotFoundException();
      const request = await tx.approvalRequest.findUnique({ where: { id: requestId } });
      if (!request) throw new NotFoundException();
      if (request.status !== 'PENDING') throw new ConflictException('This request is no longer pending');
      if (request.expiresAt <= new Date()) {
        await tx.approvalRequest.update({ where: { id: request.id }, data: { status: 'EXPIRED' } });
        return { status: 'EXPIRED' };
      }
      if (request.requesterMembershipId === user.membershipId) throw new ForbiddenException({ code: 'SELF_APPROVAL', message: 'The requester cannot vote on their own request' });
      const voter = await tx.membership.findFirst({ where: { id: user.membershipId, organizationId: user.orgId, active: true, role: 'OWNER' }, select: { id: true } });
      if (!voter) throw new ForbiddenException();
      await tx.approvalVote.create({ data: { organizationId: user.orgId, requestId: request.id, membershipId: user.membershipId, approved: data.approved } });
      await tx.auditLog.create({ data: { organizationId: user.orgId, actorMembershipId: user.membershipId, action: data.approved ? 'approval.approved' : 'approval.rejected', entityType: 'approval_request', entityId: request.id, details: {} } });
      if (!data.approved) {
        await tx.approvalRequest.update({ where: { id: request.id }, data: { status: 'REJECTED' } });
        return { status: 'REJECTED' };
      }
      const approved = await tx.approvalVote.count({ where: { requestId: request.id, approved: true } });
      if (approved < request.requiredVotes) return { status: 'PENDING' };
      const invite = await this.execute(tx, user.orgId, user.membershipId, request.type, request.payload as Record<string, unknown>);
      await tx.approvalRequest.update({ where: { id: request.id }, data: { status: 'EXECUTED' } });
      await tx.auditLog.create({ data: { organizationId: user.orgId, actorMembershipId: user.membershipId, action: 'approval.executed', entityType: 'approval_request', entityId: request.id, details: { type: request.type } } });
      return { status: 'EXECUTED', ...(invite ? { invite } : {}) };
    });
    if (result.status === 'EXPIRED') throw new GoneException({ code: 'APPROVAL_EXPIRED', message: 'This request expired' });
    if (result.invite) await this.email.send(result.invite.email, 'You are invited to Maintenance Platform', `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/accept-invite?token=${result.invite.token}`);
    return { status: result.status };
  }

  private async validateRequest(tx: Prisma.TransactionClient, organizationId: string, type: ApprovalType, payload: Prisma.InputJsonObject) {
    if (type === 'ADD_OWNER') {
      const email = String(payload.email).toLowerCase();
      const [member, invitation] = await Promise.all([
        tx.membership.findFirst({ where: { organizationId, active: true, user: { email } }, select: { id: true } }),
        tx.invitation.findFirst({ where: { organizationId, email, acceptedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } }),
      ]);
      if (member || invitation) throw new ConflictException('That person is already a member or has a pending invitation');
      await this.assertPlanLimit(tx, organizationId, 'owners');
    }
    if (type === 'REMOVE_OWNER' || type === 'DEMOTE_OWNER') {
      const membershipId = String(payload.membershipId);
      const target = await tx.membership.findFirst({ where: { id: membershipId, organizationId, role: 'OWNER', active: true }, select: { id: true } });
      if (!target) throw new NotFoundException('Active owner not found');
      if (type === 'DEMOTE_OWNER') {
        const siteIds = payload.siteIds as string[];
        const count = await tx.site.count({ where: { organizationId, id: { in: siteIds } } });
        if (count !== siteIds.length) throw new ConflictException('One or more selected sites do not belong to this organization');
      }
    }
    if (type === 'CHANGE_PLAN') {
      const plan = await tx.plan.findUnique({ where: { id: String(payload.planId) }, select: { id: true } });
      if (!plan) throw new NotFoundException('Plan not found');
    }
  }

  private async assertPlanLimit(tx: Prisma.TransactionClient, organizationId: string, resource: 'owners') {
    if (process.env.FREE_PLAN_LIMITS_ENABLED !== 'true') return;
    const subscription = await tx.subscription.findUnique({ where: { organizationId }, include: { plan: true } });
    if (subscription?.plan.name !== 'Free') return;
    const limit = subscription.plan.maxOwners ?? freePlanLimits.owners;
    const count = await tx.membership.count({ where: { organizationId, active: true, role: 'OWNER' } }) + await tx.invitation.count({ where: { organizationId, role: 'OWNER', acceptedAt: null, expiresAt: { gt: new Date() } } });
    if (count >= limit) throw new ForbiddenException({ code: 'PLAN_LIMIT_REACHED', message: `The organization has reached its ${resource} limit` });
  }

  private async execute(tx: Prisma.TransactionClient, organizationId: string, actorMembershipId: string, type: ApprovalType, payload: Record<string, unknown>): Promise<ExecutedInvite | undefined> {
    if (type === 'DELETE_ORG') {
      await tx.organization.update({ where: { id: organizationId }, data: { active: false } });
      return undefined;
    }
    if (type === 'CHANGE_BILLING') {
      await tx.organization.update({ where: { id: organizationId }, data: { billingContactEmail: payload.billingContactEmail as string | null } });
      return undefined;
    }
    if (type === 'CHANGE_PLAN') {
      await tx.subscription.update({ where: { organizationId }, data: { planId: String(payload.planId) } });
      return undefined;
    }
    if (type === 'ADD_OWNER') {
      const email = String(payload.email).toLowerCase();
      const token = `${organizationId}.${randomBytes(32).toString('base64url')}`;
      await tx.invitation.create({ data: { organizationId, email, role: 'OWNER', tokenHash: digest(token), siteIds: [], expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } });
      return { email, token };
    }
    const membershipId = String(payload.membershipId);
    const activeOwners = await tx.membership.count({ where: { organizationId, role: 'OWNER', active: true } });
    if (activeOwners <= 1) throw new ConflictException({ code: 'LAST_OWNER', message: 'An organization must retain at least one active owner' });
    if (type === 'REMOVE_OWNER') {
      await tx.membership.update({ where: { id: membershipId }, data: { active: false } });
      await tx.membershipSite.deleteMany({ where: { organizationId, membershipId } });
      await tx.$executeRaw`UPDATE organizations SET billing_owner_membership_id = CASE WHEN billing_owner_membership_id = ${membershipId}::uuid THEN NULL ELSE billing_owner_membership_id END WHERE id = ${organizationId}::uuid`;
      return undefined;
    }
    const role = payload.role as Role;
    const siteIds = payload.siteIds as string[];
    await tx.membershipSite.deleteMany({ where: { organizationId, membershipId } });
    if (role !== 'ADMIN' && siteIds.length) await tx.membershipSite.createMany({ data: siteIds.map((siteId) => ({ organizationId, membershipId, siteId })) });
    await tx.membership.update({ where: { id: membershipId }, data: { role, allSites: role === 'ADMIN' } });
    await tx.$executeRaw`UPDATE organizations SET billing_owner_membership_id = CASE WHEN billing_owner_membership_id = ${membershipId}::uuid THEN NULL ELSE billing_owner_membership_id END WHERE id = ${organizationId}::uuid`;
    return undefined;
  }
}

@Controller('approvals')
@UseGuards(AccessGuard, OwnerGuard)
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}
  @Get() list(@CurrentUser() user: Principal) { return this.approvals.list(user); }
  @Post() create(@CurrentUser() user: Principal, @Body() body: unknown) { return this.approvals.create(user, body); }
  @Post(':id/vote') vote(@CurrentUser() user: Principal, @Param('id') id: string, @Body() body: unknown) { return this.approvals.vote(user, id, body); }
  @Post(':id/revoke') revoke(@CurrentUser() user: Principal, @Param('id') id: string) { return this.approvals.revoke(user, id); }
}

@Controller('organization/billing')
@UseGuards(AccessGuard, OwnerGuard)
export class BillingController {
  constructor(private readonly prisma: PrismaService, private readonly approvals: ApprovalsService) {}

  @Get()
  get(@CurrentUser() user: Principal) {
    return this.prisma.tenant(user.orgId, async (tx) => {
      const [organization, subscription] = await Promise.all([
        tx.organization.findUnique({ where: { id: user.orgId }, select: { billingContactEmail: true } }),
        tx.subscription.findUnique({ where: { organizationId: user.orgId }, include: { plan: { select: { id: true, name: true, maxSites: true, maxOwners: true, maxUsers: true, maxAssets: true } } } }),
      ]);
      return { billingContactEmail: organization?.billingContactEmail ?? null, plan: subscription?.plan ?? null, freePlanLimitsEnabled: process.env.FREE_PLAN_LIMITS_ENABLED === 'true' };
    });
  }

  @Get('plans')
  plans() {
    return this.prisma.plan.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, maxSites: true, maxOwners: true, maxUsers: true, maxAssets: true } });
  }

  @Post('request-contact-change')
  requestContactChange(@CurrentUser() user: Principal, @Body() body: unknown) {
    return this.approvals.create(user, { type: 'CHANGE_BILLING', payload: body });
  }
}
