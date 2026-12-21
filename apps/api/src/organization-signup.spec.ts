import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth';
import type { EmailService } from './email.service';
import { PrismaService } from './prisma.service';

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
if (url) process.env.DATABASE_URL = url;
const prisma = new PrismaService();

suite('organization signup', () => {
  beforeAll(async () => { await prisma.$connect(); });
  afterAll(async () => { await prisma.$disconnect(); });

  it('allows immediate owner login and safely recovers an unverified failed signup', async () => {
    const previous = process.env.OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION;
    const previousSecret = process.env.JWT_ACCESS_SECRET;
    process.env.OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION = 'true';
    process.env.JWT_ACCESS_SECRET = 'test-signup-secret-at-least-thirty-two-characters';
    const input = { organizationName: `Signup ${randomUUID()}`, name: 'Signup Owner', email: `signup-${randomUUID()}@example.test`, password: 'A-strong-test-password-123!' };
    const email = { ensureAvailable: jest.fn(), send: jest.fn() } as unknown as EmailService;
    const auth = new AuthService(prisma, new JwtService(), email, {} as never);
    try {
      const created = await auth.register(input);
      expect(created.verificationRequired).toBe(false);
      expect((await auth.login({ email: input.email, password: input.password })).organizations).toMatchObject([{ organizationId: created.organizationId, role: 'OWNER' }]);
      await prisma.user.update({ where: { id: created.userId }, data: { emailVerifiedAt: null } });
      const recovered = await auth.register(input);
      expect(recovered.organizationId).toBe(created.organizationId);
      expect(await prisma.organization.count({ where: { name: input.organizationName } })).toBe(1);
      expect(email.send).not.toHaveBeenCalled();
    } finally {
      const user = await prisma.user.findUnique({ where: { email: input.email } });
      const org = await prisma.organization.findFirst({ where: { name: input.organizationName } });
      if (org) {
        await prisma.organization.update({ where: { id: org.id }, data: { active: false } });
        await prisma.organization.delete({ where: { id: org.id } });
      }
      if (user) await prisma.user.delete({ where: { id: user.id } });
      if (previous === undefined) delete process.env.OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION; else process.env.OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION = previous;
      if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = previousSecret;
    }
  });

  it('does not leave an account or organization when verification delivery fails', async () => {
    const previous = process.env.OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION;
    delete process.env.OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION;
    const input = { organizationName: `Signup ${randomUUID()}`, name: 'Signup Owner', email: `signup-${randomUUID()}@example.test`, password: 'A-strong-test-password-123!' };
    const email = { ensureAvailable: jest.fn(), send: jest.fn().mockRejectedValue(new Error('SMTP unavailable')) } as unknown as EmailService;
    try {
      await expect(new AuthService(prisma, new JwtService(), email, {} as never).register(input)).rejects.toThrow('SMTP unavailable');
      expect(await prisma.user.findUnique({ where: { email: input.email } })).toBeNull();
      expect(await prisma.organization.findFirst({ where: { name: input.organizationName } })).toBeNull();
    } finally {
      if (previous === undefined) delete process.env.OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION; else process.env.OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION = previous;
    }
  });
});
