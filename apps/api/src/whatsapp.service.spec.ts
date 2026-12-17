import { WhatsAppService } from './whatsapp.service';

describe('shared WhatsApp sender', () => {
  const original = { ...process.env };
  afterEach(() => { process.env = { ...original }; jest.restoreAllMocks(); });

  it('sends the invitation and OTP through the configured company sender', async () => {
    process.env.WHATSAPP_ACCESS_TOKEN = 'test-token';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123456789';
    process.env.WHATSAPP_INVITE_TEMPLATE = 'maintenance_team_invite';
    process.env.WHATSAPP_OTP_TEMPLATE = 'maintenance_login_code';
    process.env.WEB_ORIGIN = 'https://maintenance.example.test';
    const requests: { url: string; body: Record<string, unknown> }[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      requests.push({ url: String(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return { ok: true } as Response;
    });
    const service = new WhatsAppService();
    await service.sendInvitation('+919876543210', 'Sangam', 'TECHNICIAN', 'Factory No 1', 'https://maintenance.example.test/accept-invite?token=abc');
    await service.sendCode('+919876543210', '123456');
    expect(requests).toHaveLength(2);
    expect(requests[0]?.url).toContain('/123456789/messages');
    expect(requests[0]?.body).toMatchObject({ to: '919876543210', template: { name: 'maintenance_team_invite' } });
    const invite = requests[0]?.body.template as { components: { parameters: { text: string }[] }[] };
    expect(invite.components[0]?.parameters.map((parameter) => parameter.text)).toEqual(['Sangam', 'technician', 'Factory No 1', 'https://maintenance.example.test/download', 'https://maintenance.example.test/accept-invite?token=abc']);
    const otp = requests[1]?.body.template as { components: { sub_type?: string; parameters: { text: string }[] }[] };
    expect(otp.components).toMatchObject([{ parameters: [{ text: '123456' }] }, { sub_type: 'url', parameters: [{ text: '123456' }] }]);
  });
});
