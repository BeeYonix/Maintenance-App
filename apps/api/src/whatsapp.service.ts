import { Injectable, ServiceUnavailableException } from '@nestjs/common';

type TemplateComponent = { type: string; sub_type?: string; index?: string; parameters: { type: 'text'; text: string }[] };

@Injectable()
export class WhatsAppService {
  private async send(phone: string, templateName: string | undefined, components: TemplateComponent[]) {
    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    const sender = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const version = process.env.WHATSAPP_GRAPH_VERSION ?? 'v27.0';
    if (!token || !sender || !templateName) throw new ServiceUnavailableException('WhatsApp delivery is not configured');
    const response = await fetch(`https://graph.facebook.com/${version}/${sender}/messages`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: phone.replace('+', ''), type: 'template', template: { name: templateName, language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE ?? 'en_US' }, components } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new ServiceUnavailableException('WhatsApp could not deliver this message. Check sender and approved template configuration.');
  }

  sendInvitation(phone: string, organization: string, role: string, site: string, inviteUrl: string) {
    const downloadUrl = `${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}/download`;
    return this.send(phone, process.env.WHATSAPP_INVITE_TEMPLATE, [{ type: 'body', parameters: [organization, role === 'SITE_MANAGER' ? 'Factory head' : role.toLowerCase(), site, downloadUrl, inviteUrl].map((text) => ({ type: 'text' as const, text })) }]);
  }

  sendCode(phone: string, code: string) {
    return this.send(phone, process.env.WHATSAPP_OTP_TEMPLATE, [
      { type: 'body', parameters: [{ type: 'text', text: code }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
    ]);
  }
}
