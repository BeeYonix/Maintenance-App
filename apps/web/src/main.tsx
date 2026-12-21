import React from 'react';
import { createRoot } from 'react-dom/client';
import { apiRequest } from '@maintenance/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { loginSchema, registerOrganizationSchema } from '@maintenance/shared';
import { Management } from './Management';
import { AuthLayout } from './components/auth/AuthLayout';
import { InvitationFlow, DownloadPage } from './InvitationFlow';
import './style.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';
type OrganizationOption = { membershipId: string; organizationId: string; organizationName: string; role: string };
type LoginResponse = { selectionToken: string; organizations: OrganizationOption[] };
type SelectionResponse = { accessToken: string; refreshToken: string };
const SESSION_KEY = 'breakdown-buddy.web-session';

function savedSession(): SelectionResponse | null {
  try {
    const value = window.localStorage.getItem(SESSION_KEY);
    if (!value) return null;
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && 'accessToken' in parsed && 'refreshToken' in parsed && typeof parsed.accessToken === 'string' && typeof parsed.refreshToken === 'string') return parsed as SelectionResponse;
  } catch { /* Storage can be unavailable in private browsing. */ }
  return null;
}

function saveSession(value: SelectionResponse | null) {
  try {
    if (value) window.localStorage.setItem(SESSION_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(SESSION_KEY);
  } catch { /* Login still works for the current page if storage is unavailable. */ }
}

function App() {
  const [mode, setMode] = React.useState<'login' | 'signup' | 'accept' | 'forgot' | 'reset'>(() => {
    if (window.location.pathname === '/accept-invite') return 'accept';
    if (window.location.pathname === '/reset-password') return 'reset';
    return 'login';
  });
  const signup = mode === 'signup';
  const [login, setLogin] = React.useState<LoginResponse | null>(null);
  const [session, setSession] = React.useState<SelectionResponse | null>(null);
  const [sessionReady, setSessionReady] = React.useState(false);
  const [sessionRole, setSessionRole] = React.useState<'OWNER' | 'SITE_MANAGER'>('OWNER');
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const stored = savedSession();
    if (!stored) { setSessionReady(true); return; }
    let active = true;
    void apiRequest<SelectionResponse>('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: stored.refreshToken }) }, API_URL)
      .then(async (refreshed) => {
        if (active) saveSession(refreshed);
        const identity = await apiRequest<{ role: string }>('/auth/me', { headers: { authorization: `Bearer ${refreshed.accessToken}` } }, API_URL);
        if (!['OWNER', 'SITE_MANAGER'].includes(identity.role)) { if (active) saveSession(null); throw new Error('Dashboard access is no longer available.'); }
        if (active) { setSessionRole(identity.role as 'OWNER' | 'SITE_MANAGER'); setSession(refreshed); }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        if (cause && typeof cause === 'object' && 'status' in cause && [401, 403].includes(Number(cause.status))) saveSession(null);
        else setError('Could not restore your session. Check your connection and reload.');
      })
      .finally(() => { if (active) setSessionReady(true); });
    return () => { active = false; };
  }, []);

  React.useEffect(() => {
    if (!session) return;
    let refreshing = false;
    let active = true;
    const refresh = async () => {
      if (refreshing || !active) return;
      refreshing = true;
      try {
        const next = await apiRequest<SelectionResponse>('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: session.refreshToken }) }, API_URL);
        if (active) { saveSession(next); setSession(next); }
      } catch (cause) {
        if (active && cause && typeof cause === 'object' && 'status' in cause && [401, 403].includes(Number(cause.status))) { saveSession(null); setSession(null); }
      } finally { refreshing = false; }
    };
    const timer = window.setInterval(() => { void refresh(); }, 10 * 60 * 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [session]);


  React.useEffect(() => {
    if (window.location.pathname !== '/verify') return;
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) { setError('Verification link is missing its token.'); return; }
    void apiRequest('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) }, API_URL)
      .then(() => setNotice('Email verified. You can now sign in.'))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Email verification failed'));
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      const raw = Object.fromEntries(form.entries());
      const token = new URLSearchParams(window.location.search).get('token');
      if (mode === 'accept') {
        await apiRequest('/invitations/accept', { method: 'POST', body: JSON.stringify({ ...raw, token }) }, API_URL);
        setNotice('Invitation accepted. Sign in to continue.'); setMode('login');
      } else if (mode === 'reset') {
        await apiRequest('/auth/reset-password', { method: 'POST', body: JSON.stringify({ password: raw.password, token }) }, API_URL);
        setNotice('Password updated. You can now sign in.'); setMode('login');
      } else if (mode === 'forgot') {
        await apiRequest('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: raw.email }) }, API_URL);
        setNotice('If that account exists, a password reset link has been sent.'); setMode('login');
      } else if (signup) {
        const data = registerOrganizationSchema.parse(raw);
        const result = await apiRequest<{ verificationRequired: boolean }>('/auth/register-organization', { method: 'POST', body: JSON.stringify(data) }, API_URL);
        setNotice(result.verificationRequired ? 'Account created. Check your email for the verification link.' : 'Organization ready. Sign in with your email and password.');
        if (!result.verificationRequired) setMode('login');
      } else {
        const data = loginSchema.parse(raw);
        const response = await apiRequest<LoginResponse>('/auth/login', { method: 'POST', body: JSON.stringify(data) }, API_URL);
        const ownerOrganizations = response.organizations.filter((organization) => ['OWNER', 'SITE_MANAGER'].includes(organization.role));
        if (!ownerOrganizations.length) throw new Error('This dashboard is for owners and factory heads. Supervisors and technicians sign in using the mobile app.');
        setLogin({ ...response, organizations: ownerOrganizations });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Request failed');
    } finally { setBusy(false); }
  }

  async function selectOrganization(membershipId: string) {
    if (!login) return;
    setBusy(true); setError('');
    try {
      const selected = await apiRequest<SelectionResponse>('/auth/select-organization', { method: 'POST', body: JSON.stringify({ membershipId, selectionToken: login.selectionToken }) }, API_URL);
      const identity = await apiRequest<{ role: string }>('/auth/me', { headers: { authorization: `Bearer ${selected.accessToken}` } }, API_URL);
      if (!['OWNER', 'SITE_MANAGER'].includes(identity.role)) throw new Error('The web dashboard is for owners and factory heads.');
      setSessionRole(identity.role as 'OWNER' | 'SITE_MANAGER');
      saveSession(selected);
      setSession(selected);
      setLogin(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not select organization'); }
    finally { setBusy(false); }
  }

  if (!sessionReady) return <div className="auth-page" role="status" aria-live="polite" style={{ display: 'grid', placeItems: 'center' }}>Restoring your dashboard…</div>;
  if (session) return <Management session={session} role={sessionRole} onSignOut={() => { saveSession(null); setSession(null); }} />;

  return <AuthLayout><section className={`auth-card${signup ? ' auth-card--signup' : ''}`}>
    <h2>{login ? 'Choose an organization' : signup ? 'Create your organization' : mode === 'accept' ? 'Accept your invitation' : mode === 'forgot' ? 'Reset your password' : mode === 'reset' ? 'Choose a new password' : 'Dashboard sign in'}</h2>
    <p className="auth-card-subtitle">{signup ? 'You become its first owner.' : mode === 'accept' ? 'Join your maintenance team.' : mode === 'forgot' ? 'We will send you a reset link.' : mode === 'reset' ? 'Set a new password for your account.' : login ? 'Select the workspace you want to open.' : 'Owners and factory heads can sign in here.'}</p>
    {notice && <p role="status" className="auth-notice">{notice}</p>}
    {error && <p role="alert" className="auth-error">{error}</p>}
    {login ? <div className="auth-organization-list">{login.organizations.map((org) => <button key={org.membershipId} disabled={busy} onClick={() => void selectOrganization(org.membershipId)}><span>{org.organizationName}</span><small>{org.role}</small></button>)}</div> : <form className="auth-form" onSubmit={(event) => void submit(event)}>
      {signup && <label>Organization<input name="organizationName" autoComplete="organization" autoFocus required /></label>}
      {(signup || mode === 'accept') && <label>Your name<input name="name" autoComplete="name" required /></label>}
      {mode !== 'accept' && mode !== 'reset' && <label>Email<input name="email" type="email" autoComplete="email" required /></label>}
      {mode !== 'forgot' && <label>Password<input name="password" type="password" autoComplete={signup || mode === 'accept' || mode === 'reset' ? 'new-password' : 'current-password'} minLength={signup || mode === 'accept' || mode === 'reset' ? 12 : 1} required /></label>}
      <button disabled={busy} className="auth-submit">{busy ? 'Please wait...' : signup ? 'Create account' : mode === 'accept' ? 'Accept invitation' : mode === 'forgot' ? 'Send reset link' : mode === 'reset' ? 'Update password' : 'Sign in'}</button>
      {mode === 'login' ? <div className="auth-links"><button type="button" onClick={() => { setMode('forgot'); setError(''); setNotice(''); }}>Forgot password?</button><button type="button" onClick={() => { setMode('signup'); setError(''); setNotice(''); }}>Create an organization</button></div> : <button className="auth-back-link" type="button" onClick={() => { setMode('login'); setError(''); setNotice(''); }}>{signup ? 'Already registered? Sign in' : 'Back to sign in'}</button>}
    </form>}
    {(mode === 'login' || signup) && <p className="auth-footer">{signup ? 'Add factories, co-owners and your team after signing up.' : 'Supervisors and technicians use the mobile app.'}</p>}
  </section></AuthLayout>;
}
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } });
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}>{window.location.pathname === '/download' ? <DownloadPage /> : window.location.pathname === '/accept-invite' ? <InvitationFlow /> : <App />}</QueryClientProvider>);
