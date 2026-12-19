import * as bcrypt from 'bcrypt';
import { ForbiddenException, ConflictException } from '@nestjs/common';
import { UsersController } from './users';
import { LikelyCausesController } from './settings';
import type { Principal } from './guards';
import type { PrismaService } from './prisma.service';

const siteId = '11111111-1111-4111-8111-111111111111';
const orgId = '22222222-2222-4222-8222-222222222222';
const owner = { orgId, role: 'OWNER', allSites: true, siteIds: [] } as Principal;
const head = { orgId, role: 'SITE_MANAGER', allSites: false, siteIds: [siteId] } as Principal;

describe('manual staff accounts', () => {
  const input = { name: 'Test Technician', email: 'Technician@Example.com', password: 'a-strong-test-password', role: 'TECHNICIAN' as const, siteIds: [siteId] };

  it('stores a password hash and enables immediate email login for a scoped technician', async () => {
    let createdUser: Record<string, unknown> = {};
    const tx = {
      site: { findFirst: jest.fn().mockResolvedValue({ id: siteId }) },
      user: { create: jest.fn().mockImplementation(async ({ data }) => { createdUser = data; return { id: 'user-id' }; }) },
      membership: { create: jest.fn().mockResolvedValue({ id: 'membership-id', role: 'TECHNICIAN' }) },
    };
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue(null) }, tenant: jest.fn().mockImplementation(async (_orgId, fn) => fn(tx)) } as unknown as PrismaService;
    const result = await new UsersController(prisma).createStaff(owner, input);
    expect(result).toEqual({ id: 'membership-id', email: 'technician@example.com', role: 'TECHNICIAN' });
    expect(createdUser.emailVerifiedAt).toBeInstanceOf(Date);
    expect(createdUser.passwordHash).not.toBe(input.password);
    expect(await bcrypt.compare(input.password, createdUser.passwordHash as string)).toBe(true);
    expect(tx.membership.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ organizationId: orgId, role: 'TECHNICIAN', sites: { create: [{ organizationId: orgId, siteId }] } }) }));
  });

  it('prevents a unit head from assigning another unit or creating another head', async () => {
    const prisma = { user: { findUnique: jest.fn() } } as unknown as PrismaService;
    const controller = new UsersController(prisma);
    await expect(controller.createStaff(head, { ...input, siteIds: ['33333333-3333-4333-8333-333333333333'] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.createStaff(head, { ...input, role: 'SITE_MANAGER' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('refuses an existing email instead of changing another account password', async () => {
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue({ id: 'existing' }) }, tenant: jest.fn() } as unknown as PrismaService;
    await expect(new UsersController(prisma).createStaff(owner, input)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.tenant).not.toHaveBeenCalled();
  });

  it('resets only a scoped staff password and revokes existing sessions', async () => {
    const tx = {
      membership: { findFirst: jest.fn().mockResolvedValue({ role: 'TECHNICIAN', allSites: false, userId: 'user-id', sites: [{ siteId }] }) },
      user: { update: jest.fn().mockResolvedValue({}) },
      refreshToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = { tenant: jest.fn().mockImplementation(async (_orgId, fn) => fn(tx)) } as unknown as PrismaService;
    const controller = new UsersController(prisma);
    const password = 'another-strong-password';
    expect(await controller.resetStaffPassword(head, '44444444-4444-4444-8444-444444444444', { password })).toEqual({ updated: true });
    expect(await bcrypt.compare(password, tx.user.update.mock.calls[0][0].data.passwordHash)).toBe(true);
    expect(tx.refreshToken.updateMany).toHaveBeenCalled();
    tx.membership.findFirst.mockResolvedValueOnce({ role: 'TECHNICIAN', allSites: false, userId: 'other-user', sites: [{ siteId: '33333333-3333-4333-8333-333333333333' }] });
    await expect(controller.resetStaffPassword(head, '44444444-4444-4444-8444-444444444444', { password })).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.user.update).toHaveBeenCalledTimes(1);
  });
});

describe('diagnosis likely causes', () => {
  it('allows only an owner to edit the choices and rejects duplicates', async () => {
    const tx = { organizationSettings: { upsert: jest.fn().mockResolvedValue({}) } };
    const prisma = { tenant: jest.fn().mockImplementation(async (_orgId, fn) => fn(tx)) } as unknown as PrismaService;
    const controller = new LikelyCausesController(prisma);
    await expect(controller.update(head, { causes: ['Electrical'] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.update(owner, { causes: ['Electrical', 'electrical'] })).rejects.toThrow();
    expect(await controller.update(owner, { causes: ['Mechanical', 'Electrical'] })).toEqual({ causes: ['Mechanical', 'Electrical'] });
    expect(tx.organizationSettings.upsert).toHaveBeenCalledTimes(1);
  });
});
