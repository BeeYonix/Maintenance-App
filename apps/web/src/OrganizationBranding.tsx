import React from 'react';
import { apiRequest } from '@maintenance/api-client';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';
type Branding = { name: string; hasLogo: boolean; logoVersion: string | null; canEdit: boolean };

export function OrganizationBranding({ token, branding, logoUrl, onUpdated }: { token: string; branding: Branding; logoUrl: string; onUpdated: (value: Branding) => void }) {
  const [name, setName] = React.useState(branding.name);
  const [file, setFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  React.useEffect(() => setName(branding.name), [branding.name]);
  React.useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const body = new FormData(); body.append('name', name);
      if (file) body.append('logo', file);
      const updated = await apiRequest<Branding>('/organization/branding', { method: 'PATCH', headers: { authorization: `Bearer ${token}` }, body }, API_URL);
      onUpdated(updated); setFile(null); setNotice('Organization branding updated across the workspace.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update organization branding'); }
    finally { setBusy(false); }
  }

  async function removeLogo() {
    setBusy(true); setError(''); setNotice('');
    try {
      const updated = await apiRequest<Branding>('/organization/branding', { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ name, removeLogo: true }) }, API_URL);
      onUpdated(updated); setFile(null); setNotice('Organization logo removed.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not remove organization logo'); }
    finally { setBusy(false); }
  }

  return <section className="owner-branding-page">
    <div className="owner-heading"><div><h1>Organization branding</h1><p>Your organization name and logo appear on the dashboard and in the mobile app.</p></div></div>
    {error && <p role="alert" className="owner-branding-error">{error}</p>}
    {notice && <p role="status" className="owner-branding-notice">{notice}</p>}
    <form className="owner-branding-card" onSubmit={(event) => void save(event)}>
      <div className="owner-branding-card-head"><h2>Workspace identity</h2><p>Keep your factory name and logo recognizable for your team.</p></div>
      <label className="owner-branding-field">Organization name<input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={120} required /></label>
      <div className="owner-branding-field"><span>Organization logo</span><div className="owner-branding-logo-field">{preview || logoUrl ? <img src={preview || logoUrl} alt="Organization logo preview" /> : <div className="owner-branding-logo-placeholder" aria-hidden="true">Logo</div>}<div><label className="owner-branding-choose">{branding.hasLogo ? 'Replace logo' : 'Choose logo'}<input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label><small>PNG, JPG, or WebP · up to 2 MB</small></div></div></div>
      <div className="owner-branding-actions"><button disabled={busy || name.trim().length < 2} className="owner-button owner-button--yellow">{busy ? 'Saving…' : 'Save branding'}</button>{branding.hasLogo && !file && <button type="button" disabled={busy} onClick={() => void removeLogo()} className="owner-button">Remove logo</button>}</div>
    </form>
  </section>;
}
