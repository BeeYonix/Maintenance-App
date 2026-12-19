import { BadRequestException, HttpException, HttpStatus, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { PrismaService } from './prisma.service';
import { WhatsAppService } from './whatsapp.service';

export const normalizePhone = (value: string) => {
  const phone = value.replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new BadRequestException('Use a phone number with country code, for example +919876543210');
  return phone;
};

@Injectable()
export class PhoneCodesService {
  constructor(private readonly prisma: PrismaService, private readonly whatsapp: WhatsAppService) {}

  private hash(phone: string, purpose: string, code: string) {
    const pepper = process.env.PHONE_OTP_SECRET;
    if (!pepper || pepper.length < 32) throw new ServiceUnavailableException('Phone verification is not configured');
    return createHmac('sha256', pepper).update(`${phone}:${purpose}:${code}`).digest('hex');
  }

  async issue(phoneInput: string, purpose: 'LOGIN' | 'INVITE', invitationId?: string, orgId?: string) {
    const phone = normalizePhone(phoneInput);
    const now = new Date();
    const recent = await this.prisma.phoneCode.findFirst({ where: { phone, purpose, createdAt: { gt: new Date(now.getTime() - 60000) } }, orderBy: { createdAt: 'desc' } });
    if (recent) throw new HttpException('Wait one minute before requesting another code', HttpStatus.TOO_MANY_REQUESTS);
    const count = await this.prisma.phoneCode.count({ where: { phone, createdAt: { gt: new Date(now.getTime() - 3600000) } } });
    if (count >= 5) throw new HttpException('Too many codes requested. Try again later', HttpStatus.TOO_MANY_REQUESTS);
    const code = String(randomInt(0, 1000000)).padStart(6, '0');
    const row = await this.prisma.phoneCode.create({ data: { phone, purpose, invitationId, codeHash: this.hash(phone, purpose, code), expiresAt: new Date(now.getTime() + 5 * 60000) } });
    try { await this.whatsapp.sendCode(phone, code, orgId); }
    catch (error) { await this.prisma.phoneCode.delete({ where: { id: row.id } }); throw error; }
    return { accepted: true, expiresInSeconds: 300 };
  }

  async consume(phoneInput: string, purpose: 'LOGIN' | 'INVITE', code: string, invitationId?: string) {
    const phone = normalizePhone(phoneInput);
    if (!/^\d{6}$/.test(code)) throw new BadRequestException('Invalid verification code');
    const row = await this.prisma.phoneCode.findFirst({ where: { phone, purpose, invitationId: invitationId ?? null, consumedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
    if (!row || row.attempts >= 5) throw new BadRequestException('Code expired or too many attempts');
    const actual = Buffer.from(this.hash(phone, purpose, code), 'hex');
    const expected = Buffer.from(row.codeHash, 'hex');
    if (!timingSafeEqual(actual, expected)) {
      await this.prisma.phoneCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException('Invalid verification code');
    }
    const updated = await this.prisma.phoneCode.updateMany({ where: { id: row.id, consumedAt: null, attempts: { lt: 5 }, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
    if (updated.count !== 1) throw new BadRequestException('Verification code has already been used');
    return phone;
  }
}
