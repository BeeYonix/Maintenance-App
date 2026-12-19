import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { PrismaService } from './prisma.service';

type Component = { type: string; sub_type?: string; index?: string; parameters: { type: 'text'; text: string }[] };
const version = () => process.env.WHATSAPP_GRAPH_VERSION ?? 'v27.0';

@Injectable()
export class WhatsAppService {
  constructor(private readonly prisma: PrismaService) {}

  private key() {
    const raw = process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY;
    if (!raw || !/^[a-f\d]{64}$/i.test(raw)) throw new ServiceUnavailableException('WhatsApp token encryption is not configured');
    return Buffer.from(raw, 'hex');
  }

  private encrypt(token: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
  }

  private decrypt(value: string) {
    const [iv, tag, data] = value.split('.');
    if (!iv || !tag || !data) throw new ServiceUnavailableException('WhatsApp connection needs to be reconnected');
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(iv, 'base64url'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
    } catch { throw new ServiceUnavailableException('WhatsApp connection needs to be reconnected'); }
  }

  private async sender(orgId?: string) {
    if (orgId) {
      const connection = await this.prisma.tenant(orgId, (tx) => tx.whatsAppConnection.findUnique({ where: { organizationId: orgId } }));
      if (connection) return { token: this.decrypt(connection.encryptedToken), phoneNumberId: connection.phoneNumberId };
    }
    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    if (token && phoneNumberId) return { token, phoneNumberId };
    throw new ServiceUnavailableException('Connect WhatsApp in Organization settings before sending invitations or codes');
  }

  async connectionStatus(orgId: string) {
    const connection = await this.prisma.tenant(orgId, (tx) => tx.whatsAppConnection.findUnique({ where: { organizationId: orgId } }));
    let templateStatus: Record<string, string> = {};
    if (connection) {
      try {
        const response = await fetch(`https://graph.facebook.com/${version()}/${connection.businessAccountId}/message_templates?fields=name,status&limit=100`, { headers: { authorization: `Bearer ${this.decrypt(connection.encryptedToken)}` }, signal: AbortSignal.timeout(8000) });
        if (response.ok) {
          const result = await response.json() as { data?: { name: string; status: string }[] };
          templateStatus = Object.fromEntries((result.data ?? []).map((item) => [item.name, item.status]));
        }
      } catch { /* Status remains unknown if Meta is temporarily unavailable. */ }
    }
    return {
      connected: Boolean(connection), phoneNumber: connection?.displayPhoneNumber ?? null, connectedAt: connection?.connectedAt ?? null,
      metaSetupAvailable: Boolean(process.env.META_APP_ID && process.env.META_EMBEDDED_SIGNUP_CONFIG_ID && process.env.META_APP_SECRET && process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY),
      appId: process.env.META_APP_ID || null, configId: process.env.META_EMBEDDED_SIGNUP_CONFIG_ID || null,
      invitationTemplateConfigured: Boolean(process.env.WHATSAPP_INVITE_TEMPLATE), codeTemplateConfigured: Boolean(process.env.WHATSAPP_OTP_TEMPLATE),
      testTemplateConfigured: Boolean(process.env.WHATSAPP_TEST_TEMPLATE),
      invitationTemplateStatus: process.env.WHATSAPP_INVITE_TEMPLATE ? templateStatus[process.env.WHATSAPP_INVITE_TEMPLATE] ?? 'UNKNOWN' : 'NOT_CONFIGURED',
      codeTemplateStatus: process.env.WHATSAPP_OTP_TEMPLATE ? templateStatus[process.env.WHATSAPP_OTP_TEMPLATE] ?? 'UNKNOWN' : 'NOT_CONFIGURED',
    };
  }

  async connect(orgId: string, code: string, businessAccountId: string, phoneNumberId: string) {
    if (!/^\d{5,30}$/.test(businessAccountId) || !/^\d{5,30}$/.test(phoneNumberId) || !code || code.length > 2048) throw new BadRequestException('Invalid Meta connection details');
    const appId = process.env.META_APP_ID;
    const appSecret = process.env.META_APP_SECRET;
    if (!appId || !appSecret) throw new ServiceUnavailableException('Meta Embedded Signup is not configured');
    const exchange = new URL(`https://graph.facebook.com/${version()}/oauth/access_token`);
    exchange.searchParams.set('client_id', appId);
    exchange.searchParams.set('client_secret', appSecret);
    exchange.searchParams.set('code', code);
    const response = await fetch(exchange, { signal: AbortSignal.timeout(10000) });
    const exchanged = await response.json() as { access_token?: string };
    if (!response.ok || !exchanged.access_token) throw new BadRequestException('Meta did not authorize this WhatsApp account');
    const token = exchanged.access_token;
    const numbers = await fetch(`https://graph.facebook.com/${version()}/${businessAccountId}/phone_numbers?fields=id,display_phone_number&limit=100`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
    const listing = await numbers.json() as { data?: { id: string; display_phone_number: string }[] };
    const phone = listing.data?.find((item) => item.id === phoneNumberId);
    if (!numbers.ok || !phone) throw new BadRequestException('The selected phone does not belong to the authorized WhatsApp business account');
    await this.prisma.tenant(orgId, (tx) => tx.whatsAppConnection.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, businessAccountId, phoneNumberId, displayPhoneNumber: phone.display_phone_number, encryptedToken: this.encrypt(token) },
      update: { businessAccountId, phoneNumberId, displayPhoneNumber: phone.display_phone_number, encryptedToken: this.encrypt(token), connectedAt: new Date() },
    }));
    return this.connectionStatus(orgId);
  }

  async disconnect(orgId: string) {
    await this.prisma.tenant(orgId, (tx) => tx.whatsAppConnection.deleteMany({ where: { organizationId: orgId } }));
    return this.connectionStatus(orgId);
  }

  private async send(phone: string, templateName: string | undefined, components: Component[], orgId?: string) {
    if (!templateName) throw new ServiceUnavailableException('WhatsApp template is not configured');
    const { token, phoneNumberId } = await this.sender(orgId);
    const response = await fetch(`https://graph.facebook.com/${version()}/${phoneNumberId}/messages`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: phone.replace('+', ''), type: 'template', template: { name: templateName, language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE ?? 'en_US' }, components } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new ServiceUnavailableException('WhatsApp could not deliver this message. Check sender and approved template configuration.');
  }

  sendInvitation(phone: string, organization: string, role: string, site: string, inviteUrl: string, orgId?: string) {
    const downloadUrl = `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/download`;
    return this.send(phone, process.env.WHATSAPP_INVITE_TEMPLATE, [{ type: 'body', parameters: [organization, role === 'SITE_MANAGER' ? 'Factory head' : role.toLowerCase(), site, downloadUrl, inviteUrl].map((text) => ({ type: 'text' as const, text })) }], orgId);
  }

  sendCode(phone: string, code: string, orgId?: string) {
    return this.send(phone, process.env.WHATSAPP_OTP_TEMPLATE, [
      { type: 'body', parameters: [{ type: 'text', text: code }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
    ], orgId);
  }

  async sendTest(orgId: string, phone: string) {
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new BadRequestException('Enter a phone number with country code');
    const connected = await this.prisma.tenant(orgId, (tx) => tx.whatsAppConnection.findUnique({ where: { organizationId: orgId }, select: { organizationId: true } }));
    if (!connected) throw new BadRequestException('Connect an organization WhatsApp number first');
    await this.send(phone, process.env.WHATSAPP_TEST_TEMPLATE, [], orgId);
    return { sent: true };
  }
}
