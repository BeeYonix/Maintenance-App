import React from 'react';
import { apiRequest } from '@maintenance/api-client';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';
type Status = { connected: boolean; phoneNumber: string | null; connectedAt: string | null; metaSetupAvailable: boolean; appId: string | null; configId: string | null; invitationTemplateConfigured: boolean; codeTemplateConfigured: boolean; testTemplateConfigured: boolean; invitationTemplateStatus: string; codeTemplateStatus: string };
type FacebookSdk = { init: (options: Record<string, unknown>) => void; login: (callback: (response: { authResponse?: { code?: string } }) => void, options: Record<string, unknown>) => void };

export function WhatsAppConnection({ token }: { token: string }) {
  const [status, setStatus] = React.useState<Status | null>(null);
  const [phone, setPhone] = React.useState('+91');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [sdkReady, setSdkReady] = React.useState(false);

  async function request<T>(path: string, init: RequestInit = {}) {
    return apiRequest<T>(`/organization/whatsapp${path}`, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}`, 'content-type': 'application/json' } }, API_URL);
  }
  React.useEffect(() => { void request<Status>('').then(setStatus).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not load WhatsApp status')); }, [token]);
  React.useEffect(() => {
    if (!status?.metaSetupAvailable) return;
    const existing = (window as Window & { FB?: FacebookSdk }).FB;
    if (existing) { setSdkReady(true); return; }
    const script = document.createElement('script');
    script.src = 'https://connect.facebook.net/en_US/sdk.js'; script.async = true;
    script.onload = () => setSdkReady(Boolean((window as Window & { FB?: FacebookSdk }).FB));
    script.onerror = () => setError('Meta setup could not load. Check your browser connection and retry.');
    document.body.appendChild(script);
    return () => { script.onload = null; script.onerror = null; };
  }, [status?.metaSetupAvailable]);

  async function connect() {
    if (!status?.appId || !status.configId || !status.metaSetupAvailable) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const sdk = (window as Window & { FB?: FacebookSdk }).FB;
      if (!sdk) throw new Error('Meta setup is still loading. Please try again.');
      sdk.init({ appId: status.appId, version: 'v27.0', xfbml: false });
      const result = await new Promise<{ code: string; businessAccountId: string; phoneNumberId: string }>((resolve, reject) => {
        let businessAccountId = ''; let phoneNumberId = '';
        const timer = window.setTimeout(() => { cleanup(); reject(new Error('Meta setup timed out. Please try again.')); }, 180000);
        const listener = (event: MessageEvent) => {
          if (!/^https:\/\/(www\.)?facebook\.com$/.test(event.origin)) return;
          let payload: unknown = event.data;
          if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch { return; } }
          if (!payload || typeof payload !== 'object') return;
          const data = payload as { type?: string; event?: string; data?: { waba_id?: string; phone_number_id?: string } };
          if (data.type === 'WA_EMBEDDED_SIGNUP' && data.event === 'FINISH') {
            businessAccountId = data.data?.waba_id ?? ''; phoneNumberId = data.data?.phone_number_id ?? '';
          }
        };
        const cleanup = () => { window.clearTimeout(timer); window.removeEventListener('message', listener); };
        window.addEventListener('message', listener);
        sdk.login((response) => {
          const code = response.authResponse?.code;
          if (!code) { cleanup(); reject(new Error('Meta setup was cancelled or did not return an authorization code.')); return; }
          window.setTimeout(() => {
            cleanup();
            if (businessAccountId && phoneNumberId) resolve({ code, businessAccountId, phoneNumberId });
            else reject(new Error('Meta setup did not return a WhatsApp phone number.'));
          }, 1000);
        }, { config_id: status.configId, response_type: 'code', override_default_response_type: true, extras: { setup: {} } });
      });
      setStatus(await request<Status>('/connect', { method: 'POST', body: JSON.stringify(result) }));
      setNotice('WhatsApp number connected. Check the template status before inviting users.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not connect WhatsApp'); }
    finally { setBusy(false); }
  }

  async function sendTest(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await request('/test', { method: 'POST', body: JSON.stringify({ phone }) }); setNotice('Test message requested. Check WhatsApp on that phone.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not send test message'); }
    finally { setBusy(false); }
  }

  return <section className="owner-whatsapp-page owner-directory">
    <div className="owner-heading"><div><h1>WhatsApp</h1><p>Connect the number your factory heads use for invitations and verification codes.</p></div></div>
    {error && <p role="alert" className="owner-branding-error">{error}</p>}{notice && <p role="status" className="owner-branding-notice">{notice}</p>}
    <div className="owner-card owner-whatsapp-card">
      <div className="owner-whatsapp-state"><span className={`owner-badge owner-badge--${status?.connected ? 'green' : 'muted'}`}>{status?.connected ? 'Connected' : 'Not connected'}</span>{status?.phoneNumber && <strong>{status.phoneNumber}</strong>}</div>
      <p>One organization number serves every factory head. Only an owner can connect or change it.</p>
      {status?.connectedAt && <small>Connected {new Date(status.connectedAt).toLocaleString()}</small>}
      <div className="owner-whatsapp-checks"><span>Invitation template: {status?.invitationTemplateStatus ?? 'Pending'}</span><span>Login code template: {status?.codeTemplateStatus ?? 'Pending'}</span></div>
      {status?.metaSetupAvailable ? <button className="owner-button owner-button--yellow" disabled={busy || !sdkReady} onClick={() => void connect()}>{busy ? 'Connecting…' : !sdkReady ? 'Loading Meta setup…' : status.connected ? 'Change connected number' : 'Connect WhatsApp with Meta'}</button> : <p className="owner-whatsapp-pending">Meta app setup is pending. Once the app ID, signup configuration, and encryption key are installed on the server, the Connect button will appear here.</p>}
      {status?.connected && <><form className="owner-whatsapp-test" onSubmit={(event) => void sendTest(event)}><label>Test recipient number<input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="+919876543210" required /></label><button className="owner-button" disabled={busy || !status.testTemplateConfigured}>Send test message</button></form>{!status.testTemplateConfigured && <small>Configure an approved test template before sending.</small>}</>}
    </div>
  </section>;
}
