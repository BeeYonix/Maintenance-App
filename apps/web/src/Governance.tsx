import React from 'react';
import { apiRequest } from '@maintenance/api-client';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';
type Session = { accessToken: string; refreshToken: string };
type ApprovalType = 'ADD_OWNER' | 'DELETE_ORG' | 'REMOVE_OWNER' | 'DEMOTE_OWNER' | 'CHANGE_PLAN' | 'CHANGE_BILLING';
type Vote = { id: string; approved: boolean; createdAt: string; voter: { name: string | null; email: string } | null };
type Request = { id: string; type: ApprovalType; status: string; payload: Record<string, unknown>; requesterMembershipId: string; requester: { name: string | null; email: string } | null; requiredVotes: number; expiresAt: string; createdAt: string; votes: Vote[] };
type Owner = { id: string; user: { name: string | null; email: string } };
type Plan = { id: string; name: string; maxSites: number | null; maxOwners: number | null; maxUsers: number | null; maxAssets: number | null };

async function request<T>(session: Session, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${session.accessToken}`);
  return apiRequest<T>(path, { ...init, headers }, API_URL);
}

const typeLabels: Record<ApprovalType, string> = {
  ADD_OWNER: 'Invite an owner', DELETE_ORG: 'Delete this organization', REMOVE_OWNER: 'Remove an owner',
  DEMOTE_OWNER: 'Change an owner role', CHANGE_PLAN: 'Change plan', CHANGE_BILLING: 'Change billing contact',
};

export function ApprovalInbox({ session }: { session: Session }) {
  const [rows, setRows] = React.useState<Request[]>([]);
  const [owners, setOwners] = React.useState<Owner[]>([]);
  const [plans, setPlans] = React.useState<Plan[]>([]);
  const [membershipId, setMembershipId] = React.useState('');
  const [type, setType] = React.useState<ApprovalType>('ADD_OWNER');
  const [email, setEmail] = React.useState('');
  const [planId, setPlanId] = React.useState('');
  const [targetOwner, setTargetOwner] = React.useState('');
  const [targetRole, setTargetRole] = React.useState('ADMIN');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function load() {
    const [requests, me, ownerRows, availablePlans] = await Promise.all([
      request<Request[]>(session, '/approvals'),
      request<{ membershipId: string }>(session, '/auth/me'),
      request<Owner[]>(session, '/users/owners'),
      request<Plan[]>(session, '/organization/billing/plans'),
    ]);
    setRows(requests); setMembershipId(me.membershipId); setOwners(ownerRows); setPlans(availablePlans);
    if (!planId && availablePlans[0]) setPlanId(availablePlans[0].id);
    if (!targetOwner && ownerRows[0]) setTargetOwner(ownerRows[0].id);
  }

  React.useEffect(() => { void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not load approvals')); }, [session.accessToken]);

  function payload() {
    if (type === 'ADD_OWNER') return { email };
    if (type === 'DELETE_ORG') return {};
    if (type === 'REMOVE_OWNER') return { membershipId: targetOwner };
    if (type === 'DEMOTE_OWNER') return { membershipId: targetOwner, role: targetRole, siteIds: [] };
    if (type === 'CHANGE_PLAN') return { planId };
    return { billingContactEmail: email || null };
  }

  async function create(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    if (type === 'DELETE_ORG' && !window.confirm('Request deletion of this organization? Other owners must approve.')) { setBusy(false); return; }
    try {
      const row = await request<Request>(session, '/approvals', { method: 'POST', body: JSON.stringify({ type, payload: payload() }) });
      setNotice(row.status === 'EXECUTED' ? 'Change executed.' : `Request created; ${row.requiredVotes} independent owner approval(s) required.`);
      setEmail(''); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create request'); }
    finally { setBusy(false); }
  }

  async function vote(row: Request, approved: boolean) {
    if (!password) { setError('Enter your current password to confirm this vote.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await request<{ status: string }>(session, `/approvals/${row.id}/vote`, { method: 'POST', body: JSON.stringify({ approved, password }) });
      setNotice(result.status === 'EXECUTED' ? 'Approval threshold reached; change executed.' : result.status === 'PENDING' ? 'Vote recorded; more approvals are needed.' : `Request ${result.status.toLowerCase()}.`);
      setPassword(''); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not submit vote'); }
    finally { setBusy(false); }
  }

  async function revoke(row: Request) {
    setBusy(true); setError('');
    try { await request(session, `/approvals/${row.id}/revoke`, { method: 'POST' }); setNotice('Request revoked.'); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not revoke request'); }
    finally { setBusy(false); }
  }

  return <section className="grid gap-8 lg:grid-cols-[minmax(280px,0.8fr)_1.2fr]">
    <div><h2 className="mb-2 text-lg font-semibold">New approval request</h2><p className="mb-4 text-sm text-slate-600">Sensitive organization changes need independent owner approval. Approving or rejecting also asks for your current password.</p>
      <form className="grid gap-3" onSubmit={(event) => void create(event)}>
        <label className="grid gap-1 text-sm">Change<select className="rounded border p-3" value={type} onChange={(event) => setType(event.target.value as ApprovalType)}>{Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {(type === 'ADD_OWNER' || type === 'CHANGE_BILLING') && <label className="grid gap-1 text-sm">{type === 'ADD_OWNER' ? 'New owner email' : 'Billing contact email (blank clears it)'}<input className="rounded border p-3" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required={type === 'ADD_OWNER'}/></label>}
        {(type === 'REMOVE_OWNER' || type === 'DEMOTE_OWNER') && <><label className="grid gap-1 text-sm">Owner<select className="rounded border p-3" value={targetOwner} onChange={(event) => setTargetOwner(event.target.value)}>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.user.name || owner.user.email}</option>)}</select></label>{type === 'DEMOTE_OWNER' && <label className="grid gap-1 text-sm">New role<select className="rounded border p-3" value={targetRole} onChange={(event) => setTargetRole(event.target.value)}><option>ADMIN</option><option>VIEWER</option><option>SITE_MANAGER</option><option>SUPERVISOR</option><option>TECHNICIAN</option></select></label>}</>}
        {type === 'CHANGE_PLAN' && <label className="grid gap-1 text-sm">New plan<select className="rounded border p-3" value={planId} onChange={(event) => setPlanId(event.target.value)}>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label>}
        {type === 'DELETE_ORG' && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">The organization will be deactivated after approval. Members will no longer be able to sign in to it.</p>}
        <button disabled={busy || ((type === 'REMOVE_OWNER' || type === 'DEMOTE_OWNER') && !targetOwner) || (type === 'CHANGE_PLAN' && !planId)} className="rounded bg-sky-800 p-3 font-semibold text-white disabled:opacity-50">Submit request</button>
      </form>
    </div>
    <div><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">Owner approval inbox</h2><p className="text-sm text-slate-600">Requests expire after 48 hours.</p></div><button className="rounded border px-3 py-2 text-sm" onClick={() => void load()}>Refresh</button></div>
      {error && <p role="alert" className="mt-3 rounded bg-red-50 p-3 text-sm text-red-800">{error}</p>}{notice && <p role="status" className="mt-3 rounded bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      <label className="mt-4 grid gap-1 text-sm">Current password for each vote<input className="rounded border p-3" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)}/></label>
      <div className="mt-4 grid gap-3">{rows.map((row) => { const approvals = row.votes.filter((vote) => vote.approved).length; const own = row.requesterMembershipId === membershipId; return <article key={row.id} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><b>{typeLabels[row.type]}</b><p className="mt-1 text-sm text-slate-600">Requested by {row.requester?.name || row.requester?.email || 'an organization member'}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{row.status}</span></div><p className="mt-2 break-words text-sm">{JSON.stringify(row.payload)}</p><p className="mt-2 text-xs text-slate-500">{approvals}/{row.requiredVotes} approvals · expires {new Date(row.expiresAt).toLocaleString()}</p>{row.votes.length > 0 && <p className="mt-2 text-xs text-slate-500">{row.votes.map((vote) => `${vote.voter?.name || vote.voter?.email || 'Owner'} ${vote.approved ? 'approved' : 'rejected'}`).join(' · ')}</p>}<div className="mt-3 flex flex-wrap gap-2">{row.status === 'PENDING' && !own && <><button disabled={busy} onClick={() => void vote(row, true)} className="rounded bg-emerald-700 px-3 py-2 text-sm font-semibold text-white">Approve</button><button disabled={busy} onClick={() => void vote(row, false)} className="rounded border border-red-200 px-3 py-2 text-sm font-semibold text-red-700">Reject</button></>}{row.status === 'PENDING' && own && <button disabled={busy} onClick={() => void revoke(row)} className="rounded border px-3 py-2 text-sm">Revoke request</button>}</div></article>; })}{rows.length === 0 && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">No approval requests yet.</p>}</div>
    </div>
  </section>;
}

export function BillingWorkspace({ session }: { session: Session }) {
  const [billing, setBilling] = React.useState<{ billingContactEmail: string | null; plan: Plan | null; freePlanLimitsEnabled: boolean } | null>(null);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  async function load() { setBilling(await request(session, '/organization/billing')); }
  React.useEffect(() => { void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not load billing')); }, [session.accessToken]);
  return <section className="max-w-3xl"><h2 className="mb-2 text-lg font-semibold">Billing contact and plan</h2><p className="mb-5 text-sm text-slate-600">Billing changes are recorded as approval requests and take effect after the owner threshold is met.</p>{error && <p role="alert" className="mb-3 rounded bg-red-50 p-3 text-red-800">{error}</p>}{notice && <p role="status" className="mb-3 rounded bg-emerald-50 p-3 text-emerald-800">{notice}</p>}{billing && <><div className="mb-5 grid gap-3 sm:grid-cols-2"><article className="rounded-xl border p-4"><span className="text-xs uppercase tracking-wide text-slate-500">Current plan</span><p className="mt-1 text-lg font-semibold">{billing.plan?.name ?? 'No plan'}</p></article><article className="rounded-xl border p-4"><span className="text-xs uppercase tracking-wide text-slate-500">Billing contact</span><p className="mt-1 text-lg font-semibold">{billing.billingContactEmail ?? 'Not set'}</p></article></div><p className="mb-5 text-sm text-slate-600">Free-plan limits are currently {billing.freePlanLimitsEnabled ? 'enabled' : 'disabled'} by the platform feature flag.</p><form className="grid gap-3 sm:grid-cols-[1fr_auto]" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); const value = String(form.get('billingContactEmail') || '') || null; void request(session, '/organization/billing/request-contact-change', { method: 'POST', body: JSON.stringify({ billingContactEmail: value }) }).then(() => { setNotice('Billing contact change requested. Review it in the Approvals inbox.'); }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not request change')); }}><label className="grid gap-1 text-sm">Request a new billing email<input className="rounded border p-3" name="billingContactEmail" type="email" placeholder="finance@example.com"/></label><button className="self-end rounded bg-sky-800 px-4 py-3 font-semibold text-white">Request change</button></form></>}</section>;
}

type OrganizationUsage = { id: string; name: string; slug: string; active: boolean; createdAt: string; plan: Plan | null; sites: number; users: number; owners: number; assets: number; openTickets: number };

export function AdminWorkspace({ session }: { session: Session }) {
  const [items, setItems] = React.useState<OrganizationUsage[]>([]);
  const [limitsEnabled, setLimitsEnabled] = React.useState(false);
  const [ownerEmails, setOwnerEmails] = React.useState<Record<string, string>>({});
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');
  React.useEffect(() => { void request<{ items: OrganizationUsage[]; freePlanLimitsEnabled: boolean }>(session, '/admin/organizations').then((result) => { setItems(result.items); setLimitsEnabled(result.freePlanLimitsEnabled); }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Super-admin access is unavailable')); }, [session.accessToken]);
  if (error) return <section><h2 className="text-lg font-semibold">System administration</h2><p role="alert" className="mt-3 rounded bg-amber-50 p-3 text-amber-900">{error}. Configure your sign-in email in `SUPER_ADMIN_EMAILS` to enable this view.</p></section>;
  async function inviteSecondOwner(item: OrganizationUsage) {
    const email = ownerEmails[item.id]?.trim(); if (!email) return;
    try { await request(session, `/admin/organizations/${item.id}/bootstrap-owner`, { method: 'POST', body: JSON.stringify({ email }) }); setNotice(`Bootstrap owner invitation sent for ${item.name}.`); setOwnerEmails((current) => ({ ...current, [item.id]: '' })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not send bootstrap invitation'); }
  }
  return <section><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">Organizations and usage</h2><p className="text-sm text-slate-600">Read-only platform overview. Free-plan limit enforcement is {limitsEnabled ? 'enabled' : 'disabled'}.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-sm">{items.length} organizations</span></div>{notice && <p role="status" className="mt-3 rounded bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}<div className="mt-4 overflow-x-auto rounded-xl border"><table className="min-w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{['Organization','Status','Plan','Sites','Owners','Users','Assets','Open tickets','Created','Bootstrap owner'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id} className="border-t"><td className="px-3 py-3 font-medium">{item.name}<span className="block text-xs font-normal text-slate-500">{item.slug}</span></td><td className="px-3 py-3">{item.active ? 'Active' : 'Deactivated'}</td><td className="px-3 py-3">{item.plan?.name ?? '—'}</td><td className="px-3 py-3">{item.sites}</td><td className="px-3 py-3">{item.owners}</td><td className="px-3 py-3">{item.users}</td><td className="px-3 py-3">{item.assets}</td><td className="px-3 py-3">{item.openTickets}</td><td className="px-3 py-3">{new Date(item.createdAt).toLocaleDateString()}</td><td className="min-w-64 px-3 py-3">{item.active && item.owners === 1 ? <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void inviteSecondOwner(item); }}><input className="min-w-40 rounded border p-2" type="email" required placeholder="Second owner email" value={ownerEmails[item.id] ?? ''} onChange={(event) => setOwnerEmails((current) => ({ ...current, [item.id]: event.target.value }))}/><button className="rounded bg-sky-800 px-2 py-1 text-xs font-semibold text-white">Invite</button></form> : '—'}</td></tr>)}</tbody></table></div><p className="mt-3 text-xs text-slate-500">The platform bootstrap invitation is only available while an active organization has one owner. Normal owner changes go through approvals.</p></section>;
}
