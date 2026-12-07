import React from 'react';
import { apiRequest } from '@maintenance/api-client';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';

export function MemberPhoneEditor({ membershipId, phone, token }: { membershipId: string; phone: string | null; token: string }) {
  const [value, setValue] = React.useState(phone ?? '');
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');
  React.useEffect(() => setValue(phone ?? ''), [phone]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setNotice(''); setError('');
    try {
      await apiRequest(`/users/${membershipId}/phone`, { method: 'PATCH', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ phone: value.trim() || null }) }, API_URL);
      setNotice('Phone saved. Supervisors can now call this technician.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save phone number'); }
    finally { setBusy(false); }
  }

  return <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(event) => void save(event)}>
    <label className="sr-only" htmlFor={`phone-${membershipId}`}>Technician phone</label>
    <input id={`phone-${membershipId}`} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" type="tel" placeholder="Technician phone, e.g. +919876543210" value={value} onChange={(event) => setValue(event.target.value)} />
    <button disabled={busy} className="rounded-lg bg-sky-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save phone'}</button>
    {notice && <p role="status" className="w-full text-xs text-emerald-700">{notice}</p>}
    {error && <p role="alert" className="w-full text-xs text-red-700">{error}</p>}
  </form>;
}
