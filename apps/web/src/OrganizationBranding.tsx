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

  return <section className="max-w-2xl">
    <div className="mb-5"><p className="text-xs font-semibold uppercase tracking-[.16em] text-sky-800">Workspace identity</p><h2 className="mt-1 text-xl font-bold">Organization branding</h2><p className="mt-1 text-sm text-slate-600">Your organization name and logo appear in both the owner dashboard and mobile app.</p></div>
    {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <form className="grid gap-5 rounded-2xl border border-slate-200 bg-slate-50 p-5" onSubmit={(event) => void save(event)}>
      <label className="grid gap-1.5 text-sm font-semibold text-slate-700">Organization name<input className="rounded-lg border border-slate-300 bg-white p-3 font-normal" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={120} required /></label>
      <div className="grid gap-2"><span className="text-sm font-semibold text-slate-700">Organization logo</span><div className="flex min-h-24 items-center gap-4 rounded-xl border border-dashed border-slate-300 bg-white p-4">{preview || logoUrl ? <img src={preview || logoUrl} alt="Organization logo preview" className="h-16 w-16 rounded-lg border border-slate-200 bg-white object-contain p-1" /> : <div aria-hidden="true" className="grid h-16 w-16 place-items-center rounded-lg bg-slate-100 text-xl font-bold text-slate-400">Logo</div>}<div className="min-w-0"><label className="inline-flex cursor-pointer rounded-lg bg-sky-800 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-900">{branding.hasLogo ? 'Replace logo' : 'Choose logo'}<input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label><p className="mt-2 text-xs text-slate-500">PNG, JPG, or WebP · up to 2 MB</p></div></div></div>
      <div className="flex flex-wrap gap-2"><button disabled={busy || name.trim().length < 2} className="rounded-lg bg-sky-800 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save branding'}</button>{branding.hasLogo && !file && <button type="button" disabled={busy} onClick={() => void removeLogo()} className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 disabled:opacity-50">Remove logo</button>}</div>
    </form>
  </section>;
}
