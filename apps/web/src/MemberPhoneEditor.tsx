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
      setNotice('Phone number saved.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save phone number'); }
    finally { setBusy(false); }
  }

  return <form className="owner-phone-form" onSubmit={(event) => void save(event)}>
    <label className="sr-only" htmlFor={`phone-${membershipId}`}>Phone number</label>
    <input id={`phone-${membershipId}`} type="tel" placeholder="Phone number, e.g. +919876543210" value={value} onChange={(event) => setValue(event.target.value)} />
    <button disabled={busy} type="submit">{busy ? 'Saving...' : 'Save phone'}</button>
    {notice && <p role="status" className="owner-phone-notice">{notice}</p>}
    {error && <p role="alert" className="owner-phone-error">{error}</p>}
  </form>;
}
