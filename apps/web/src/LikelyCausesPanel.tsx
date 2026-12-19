import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@maintenance/api-client';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';

export function LikelyCausesPanel({ token }: { token: string }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['organization-likely-causes', token], queryFn: () => apiRequest<{ causes: string[] }>('/organization/likely-causes', { headers: { authorization: `Bearer ${token}` } }, API_URL) });
  const [causes, setCauses] = React.useState<string[]>([]);
  const [newCause, setNewCause] = React.useState('');
  const [error, setError] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => { if (query.data) setCauses(query.data.causes); }, [query.data]);

  function add(event: React.FormEvent) {
    event.preventDefault(); setError(''); setMessage('');
    const name = newCause.trim();
    if (name.length < 2 || name.length > 40) { setError('Use 2–40 characters for a cause.'); return; }
    if (causes.some((cause) => cause.toLocaleLowerCase() === name.toLocaleLowerCase())) { setError('This cause is already listed.'); return; }
    if (causes.length >= 30) { setError('You can add up to 30 causes.'); return; }
    setCauses((current) => [...current, name]); setNewCause('');
  }

  async function save() {
    setError(''); setMessage('');
    if (!causes.length) { setError('Keep at least one likely cause.'); return; }
    setSaving(true);
    try {
      await apiRequest('/organization/likely-causes', { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ causes }) }, API_URL);
      await client.invalidateQueries({ queryKey: ['organization-likely-causes', token] });
      setMessage('Likely causes saved for technicians.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save likely causes.'); }
    finally { setSaving(false); }
  }

  return <section className="owner-settings-card owner-causes-card"><div className="owner-settings-card-head"><div><h2>Diagnosis likely causes</h2><p>These choices appear in the technician app when setting a repair ETA.</p></div></div>
    {query.isLoading ? <p>Loading causes…</p> : query.error ? <p role="alert" className="owner-settings-error">Could not load likely causes.</p> : <><div className="owner-causes-list">{causes.map((cause) => <div key={cause} className="owner-causes-item"><span>{cause}</span><button type="button" disabled={saving || causes.length === 1} aria-label={`Remove ${cause}`} onClick={() => { setCauses((current) => current.filter((item) => item !== cause)); setMessage(''); }}>Remove</button></div>)}</div><form className="owner-causes-add" onSubmit={add}><input aria-label="New likely cause" placeholder="New likely cause" maxLength={40} value={newCause} onChange={(event) => setNewCause(event.target.value)} /><button type="submit" disabled={saving}>Add cause</button></form><div className="owner-settings-actions"><button type="button" className="owner-button owner-button--yellow" disabled={saving || !causes.length} onClick={() => void save()}>{saving ? 'Saving…' : 'Save causes'}</button></div></>}
    {error && <p role="alert" className="owner-settings-error">{error}</p>}{message && <p role="status" className="owner-message">{message}</p>}
  </section>;
}
