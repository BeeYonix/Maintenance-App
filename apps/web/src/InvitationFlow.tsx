import React from 'react';
import { apiRequest } from '@maintenance/api-client';
import './invitation-flow.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';
type Details = { organization: string; role: string; factory: string; channel: 'WHATSAPP' | 'EMAIL'; phoneEnding: string | null; email: string | null; expiresAt: string };
const titleRole = (role: string) => role === 'SITE_MANAGER' ? 'Factory head' : role.toLowerCase().replace(/^./, (letter) => letter.toUpperCase());

export function InvitationFlow() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [details, setDetails] = React.useState<Details | null>(null);
  const [stage, setStage] = React.useState<'loading' | 'intro' | 'code' | 'finish' | 'ready' | 'error'>('loading');
  const [name, setName] = React.useState('');
  const [code, setCode] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [proof, setProof] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [seconds, setSeconds] = React.useState(0);

  React.useEffect(() => {
    if (!token) { setMessage('This invitation link is incomplete. Ask your factory head for a new one.'); setStage('error'); return; }
    void apiRequest<Details>('/invitations/details', { method: 'POST', body: JSON.stringify({ token }) }, API_URL)
      .then((result) => { setDetails(result); setStage('intro'); })
      .catch(() => { setMessage('This invitation has expired or was already used. Ask your factory head for a new one.'); setStage('error'); });
  }, [token]);
  React.useEffect(() => { if (seconds <= 0) return; const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000); return () => window.clearTimeout(timer); }, [seconds]);

  async function sendCode() {
    setBusy(true); setMessage('');
    try { await apiRequest('/invitations/phone-code', { method: 'POST', body: JSON.stringify({ token }) }, API_URL); setSeconds(60); setStage('code'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not send the code'); }
    finally { setBusy(false); }
  }
  async function verifyCode(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try { const result = await apiRequest<{ proof: string }>('/invitations/verify-phone-code', { method: 'POST', body: JSON.stringify({ token, code }) }, API_URL); setProof(result.proof); setStage('finish'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not verify the code'); }
    finally { setBusy(false); }
  }
  async function finish(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      await apiRequest(details?.channel === 'WHATSAPP' ? '/invitations/accept-phone' : '/invitations/accept', { method: 'POST', body: JSON.stringify(details?.channel === 'WHATSAPP' ? { token, name: name.trim(), proof } : { token, name: name.trim(), password }) }, API_URL);
      setStage('ready');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not complete setup'); }
    finally { setBusy(false); }
  }

  return <main className="invite-page"><div className="invite-wrap"><header className="invite-brand"><img className="invite-mark" src="/breakdown-buddy.svg" alt=""/><span className="brand-name"><span>B</span>reakdown <span>B</span>uddy</span></header><section className="invite-card">
    {stage === 'loading' && <><div className="invite-icon">⋯</div><h1>Checking your invitation</h1><p>Please wait a moment.</p></>}
    {stage === 'error' && <><div className="invite-icon invite-icon--error">!</div><h1>Invitation unavailable</h1><p role="alert">{message}</p><a className="invite-secondary" href="/download">Download Android app</a></>}
    {stage === 'intro' && details && <><div className="invite-eyebrow">YOU'RE INVITED</div><h1>Join {details.organization}</h1><p>Your factory team is ready for you.</p><div className="invite-summary"><div><span>Role</span><strong>{titleRole(details.role)}</strong></div><div><span>Factory</span><strong>{details.factory}</strong></div><div><span>Sent to</span><strong>{details.channel === 'WHATSAPP' ? `WhatsApp ending in ${details.phoneEnding}` : details.email}</strong></div></div>{details.channel === 'WHATSAPP' ? <button className="invite-primary" disabled={busy} onClick={() => void sendCode()}>{busy ? 'Sending code…' : 'Send WhatsApp code'}</button> : <form onSubmit={(event) => void finish(event)} className="invite-form"><label>Your name<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label><label>Create password<input required minLength={12} type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label><button className="invite-primary" disabled={busy}>{busy ? 'Joining…' : 'Accept invitation'}</button></form>}<a className="invite-secondary" href="/download">Download Android app</a><small>Invitation expires {new Date(details.expiresAt).toLocaleString()}.</small></>}
    {stage === 'code' && details && <><div className="invite-eyebrow">VERIFY YOUR NUMBER</div><h1>Enter your WhatsApp code</h1><p>We sent a six-digit code to the number ending in {details.phoneEnding}.</p><form className="invite-form" onSubmit={(event) => void verifyCode(event)}><label>Verification code<input autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label><button className="invite-primary" disabled={busy || code.length !== 6}>{busy ? 'Verifying…' : 'Verify code'}</button></form><button className="invite-text-button" disabled={busy || seconds > 0} onClick={() => void sendCode()}>{seconds > 0 ? `Resend code in ${seconds}s` : 'Resend code'}</button><small>Code expires five minutes after it is sent.</small></>}
    {stage === 'finish' && details && <><div className="invite-icon invite-icon--success">✓</div><div className="invite-eyebrow" style={{ marginTop: 20 }}>NUMBER VERIFIED</div><h1>Finish your setup</h1><p>You're joining {details.organization} as {titleRole(details.role)} at {details.factory}.</p><form className="invite-form" onSubmit={(event) => void finish(event)}><label>Your name<input autoFocus required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label><button className="invite-primary" disabled={busy || !name.trim()}>{busy ? 'Creating account…' : 'Complete setup'}</button></form><small>This verified invitation can be used once.</small></>}
    {stage === 'ready' && <><div className="invite-icon invite-icon--success">✓</div><h1>Account ready</h1><p>Open the Maintenance app and sign in with your verified phone number.</p><a className="invite-primary invite-link" href="maintenance://">Open app</a><a className="invite-secondary" href="/download">Download Android app</a></>}
    {message && stage !== 'error' && <p className="invite-error" role="alert">{message}</p>}
  </section><footer className="invite-footer">One team. Every machine running.</footer></div></main>;
}

export function DownloadPage() {
  const [available, setAvailable] = React.useState(false);
  React.useEffect(() => { void fetch('/downloads/maintenance-latest.apk', { method: 'HEAD' }).then((response) => setAvailable(response.ok && /android|octet-stream/i.test(response.headers.get('content-type') ?? ''))).catch(() => setAvailable(false)); }, []);
  return <main className="invite-page"><div className="invite-wrap"><header className="invite-brand"><img className="invite-mark" src="/breakdown-buddy.svg" alt=""/><span className="brand-name"><span>B</span>reakdown <span>B</span>uddy</span></header><section className="invite-card"><div className="invite-eyebrow">ANDROID APP</div><h1>Maintenance in your pocket</h1><p>Receive tickets, respond to breakdowns, and follow repairs from your phone.</p><div className="invite-summary"><div><span>App</span><strong>Breakdown Buddy</strong></div><div><span>For</span><strong>Factory heads, supervisors and technicians</strong></div><div><span>Sign in</span><strong>Use the email and password provided by your owner or unit head</strong></div></div>{available ? <a className="invite-primary invite-link" href="/downloads/maintenance-latest.apk" download>Download for Android</a> : <div className="invite-unavailable" role="status">The latest APK is being prepared. Please check back after your factory head shares the download link.</div>}<div className="invite-steps"><h2>After downloading</h2><ol><li>Open the APK from your phone's Downloads.</li><li>Allow installation from this source if Android asks.</li><li>Open Breakdown Buddy and sign in.</li></ol></div></section><footer className="invite-footer">Only install from your company's maintenance.avtlgrp.com link.</footer></div></main>;
}
