import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, compareMachinesByCode, machineLabel, connectPlatformSocket, type DashboardMachine, type PlatformSocket } from '@maintenance/api-client';
import { useAlertsFeed, useBrokenMachines, useDashboardSocket, useDashboardSummary, useMaintenanceMachines, useSiteSummaries, useCountdown } from '@maintenance/dashboard-core';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';
type Session = { accessToken: string };

function Duration({ since, serverTime }: { since: string; serverTime: string }) {
  const elapsed = Math.max(0, Date.parse(serverTime) - Date.parse(since));
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const total = Math.floor((elapsed + now - (Date.parse(serverTime) || now)) / 1000);
  return <span>{Math.floor(total / 3600)}h {Math.floor(total % 3600 / 60)}m</span>;
}

function MachineCard({ machine, serverTime, onOpen }: { machine: DashboardMachine; serverTime: string; onOpen: () => void }) {
  const countdown = useCountdown(machine.activeTicket?.etaAt, serverTime);
  return <button onClick={onOpen} className="machine-status-card w-full rounded-xl border bg-white p-4 text-left hover:border-sky-400">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><b>{machineLabel(machine)}</b><p className="text-sm text-slate-500">{machine.site.name} · {machine.site.code}</p></div><span className={`rounded-full px-2 py-1 text-xs font-semibold ${machine.status === 'BROKEN' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>{machine.status === 'BROKEN' ? 'Broken' : 'Under maintenance'}</span></div>
    {machine.activeTicket && <div className="mt-3 text-sm text-slate-700"><div className="font-medium">{machine.activeTicket.ticketNo} · {machine.activeTicket.description}</div><div className="mt-1 text-slate-500">Raised by {machine.activeTicket.raisedBy.user.name || machine.activeTicket.raisedBy.user.email} · {machine.activeTicket.assignedTo ? `Assigned to ${machine.activeTicket.assignedTo.user.name || machine.activeTicket.assignedTo.user.email}` : 'Unassigned'}</div><div className="mt-1 text-xs text-slate-500">Down {machine.activeTicket.brokenSince ? <Duration since={machine.activeTicket.brokenSince} serverTime={serverTime} /> : '—'}{countdown !== null && ` · ETA in ${Math.ceil(countdown / 60000)} min`}</div></div>}
    {!machine.activeTicket && <p className="mt-2 text-sm text-slate-500">No active ticket details.</p>}
  </button>;
}

function MachineDetail({ machine, onClose }: { machine: DashboardMachine; onClose: () => void }) {
  const ticket = machine.activeTicket;
  return <div className="machine-dialog-backdrop fixed inset-0 z-20 grid place-items-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={`${machineLabel(machine)} details`} className="machine-dialog max-h-[90vh] w-full max-w-2xl overflow-auto rounded-xl bg-white p-5 shadow-xl"><div className="flex justify-between gap-4"><div><h2 className="text-xl font-bold">{machineLabel(machine)}</h2><p className="text-sm text-slate-500">{machine.site.name} · {machine.status}</p></div><button className="rounded border px-3 py-1" onClick={onClose}>Close</button></div>{ticket ? <><h3 className="mt-5 font-semibold">{ticket.ticketNo} · {ticket.description}</h3><p className="mt-1 text-sm text-slate-600">Raised by {ticket.raisedBy.user.name || ticket.raisedBy.user.email}; {ticket.assignedTo ? `assigned to ${ticket.assignedTo.user.name || ticket.assignedTo.user.email}` : 'not assigned'}</p>{ticket.diagnosis && <p className="mt-2 text-sm">Diagnosis: {ticket.diagnosis}</p>}<div className="mt-4 grid gap-2 sm:grid-cols-2">{ticket.attachments.map((photo, i) => <img key={`${photo.url}-${i}`} src={photo.url} alt={`Ticket attachment ${i + 1}`} className="max-h-64 w-full rounded object-cover" />)}</div><h4 className="mt-5 font-semibold">Ticket timeline</h4><ol className="mt-2 grid gap-3 border-l pl-4">{[...ticket.events.map((event) => ({ at: event.createdAt, label: event.type, detail: JSON.stringify(event.details ?? {}) })), ...ticket.comments.map((comment) => ({ at: comment.createdAt, label: comment.author.user.name || comment.author.user.email, detail: comment.body }))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map((item, i) => <li key={`${item.at}-${i}`} className="text-sm"><b>{item.label}</b><span className="ml-2 text-xs text-slate-500">{new Date(item.at).toLocaleString()}</span><p className="break-words text-slate-600">{item.detail}</p></li>)}</ol></> : <p className="mt-4 text-slate-600">There is no active ticket for this machine.</p>}</section></div>;
}

function Alerts({ token }: { token: string }) {
  const query = useAlertsFeed(API_URL, token);
  const [message, setMessage] = React.useState('');
  async function act(id: string, action: 'acknowledge' | 'claim') {
    try { await apiRequest(`/notifications/${id}/${action}`, { method: 'POST', headers: { authorization: `Bearer ${token}` } }, API_URL); await query.refetch(); setMessage(action === 'claim' ? 'Alert claimed.' : 'Alert acknowledged.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not update alert.'); }
  }
  if (query.isLoading) return <p>Loading alerts…</p>;
  return <section className="dashboard-section"><h2 className="mb-3 text-lg font-semibold">Alerts</h2>{message && <p role="status" className="mb-3 text-sm text-sky-800">{message}</p>}<div className="grid gap-3">{query.data?.items.map((alert) => <article key={alert.id} className="rounded-lg border border-slate-200 bg-white p-4"><div className="flex flex-wrap justify-between gap-2"><b>{alert.title}</b><span className="text-xs text-slate-500">{alert.priority} · {new Date(alert.createdAt).toLocaleString()}</span></div><p className="mt-1 text-sm text-slate-600">{alert.body}</p><div className="mt-3 flex gap-2">{!alert.claimedAt && <button onClick={() => void act(alert.id, 'claim')} className="rounded bg-sky-800 px-3 py-1.5 text-sm text-white">Claim</button>}{!alert.acknowledgedAt && <button onClick={() => void act(alert.id, 'acknowledge')} className="rounded border px-3 py-1.5 text-sm">Acknowledge</button>}{alert.acknowledgedAt && <span className="text-xs text-emerald-700">Acknowledged</span>}</div></article>)}</div>{query.data?.items.length === 0 && <p className="text-sm text-slate-500">No recent alerts.</p>}</section>;
}

type TicketRow = { id: string; ticketNo: string; description: string; status: string; createdAt: string; site: { name: string; code: string }; asset: { name: string; machineCode: string | null }; raisedBy: { user: { name: string | null; email: string } }; assignedTo: { user: { name: string | null; email: string } } | null };
function TicketHistory({ token, siteCode }: { token: string; siteCode?: string }) {
  const [items, setItems] = React.useState<TicketRow[]>([]);
  const [filter, setFilter] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    let active = true; setLoading(true); setError('');
    const params = new URLSearchParams({ limit: '100' });
    if (siteCode) params.set('siteCode', siteCode);
    if (status) params.set('status', status);
    void apiRequest<{ items: TicketRow[] }>(`/tickets?${params}`, { headers: { authorization: `Bearer ${token}` } }, API_URL).then((result) => { if (active) setItems(result.items); }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load tickets'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, siteCode, status]);
  const visible = items.filter((ticket) => `${ticket.ticketNo} ${machineLabel(ticket.asset)} ${ticket.site.name} ${ticket.description}`.toLowerCase().includes(filter.toLowerCase()));
  return <section className="dashboard-section"><h3 className="mb-3 text-lg font-semibold">Ticket history</h3><div className="mb-3 grid gap-2 sm:grid-cols-2"><input aria-label="Filter tickets" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by ticket, machine, or site" className="rounded border p-3"/><select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded border p-3"><option value="">All statuses</option>{['RAISED','ACCEPTED','REPAIR_IN_PROGRESS','RESOLVED_BY_TECH','CLOSED'].map((value) => <option key={value}>{value}</option>)}</select></div>{error && <p role="alert">{error}</p>}{loading ? <p>Loading tickets…</p> : <div className="grid gap-3">{visible.map((ticket) => <article key={ticket.id} className="rounded-lg border border-slate-200 bg-white p-4"><div className="flex flex-wrap justify-between gap-2"><b>{ticket.ticketNo} · {machineLabel(ticket.asset)}</b><span className="text-xs text-slate-500">{ticket.status} · {new Date(ticket.createdAt).toLocaleString()}</span></div><p className="mt-1 text-sm text-slate-600">{ticket.site.name} · {ticket.description}</p><p className="mt-1 text-xs text-slate-500">Raised by {ticket.raisedBy.user.name || ticket.raisedBy.user.email}{ticket.assignedTo && ` · Assigned to ${ticket.assignedTo.user.name || ticket.assignedTo.user.email}`}</p></article>)}</div>}{!loading && visible.length === 0 && <p className="text-sm text-slate-500">No matching tickets.</p>}</section>;
}

export function Dashboard({ session }: { session: Session }) {
  const [siteId, setSiteId] = React.useState('');
  const [selected, setSelected] = React.useState<DashboardMachine | null>(null);
  const [openedStatus, setOpenedStatus] = React.useState<'RUNNING' | 'BROKEN' | 'UNDER_MAINTENANCE' | null>(null);
  const queryClient = useQueryClient();
  const [tab, setTab] = React.useState<'overview' | 'alerts' | 'tickets' | 'owners'>('overview');
  const summary = useDashboardSummary(API_URL, session.accessToken, siteId || undefined);
  const sites = useSiteSummaries(API_URL, session.accessToken);
  const broken = useBrokenMachines(API_URL, session.accessToken, siteId || undefined);
  const maintenance = useMaintenanceMachines(API_URL, session.accessToken, siteId || undefined);
  const running = useQuery({ queryKey: ['dashboard', 'machines', 'RUNNING', siteId], enabled: openedStatus === 'RUNNING', queryFn: () => apiRequest<{ items: DashboardMachine[]; serverTime: string }>(`/dashboard/machines?status=RUNNING${siteId ? `&siteId=${encodeURIComponent(siteId)}` : ''}`, { headers: { authorization: `Bearer ${session.accessToken}` } }, API_URL), refetchInterval: 15_000 });
  const [socket, setSocket] = React.useState<PlatformSocket | null>(null);
  useDashboardSocket(socket, queryClient);
  React.useEffect(() => { const connection = connectPlatformSocket(API_URL, session.accessToken); setSocket(connection); return () => { connection.disconnect(); setSocket(null); }; }, [session.accessToken]);
  const machines = [...(broken.data?.items ?? []), ...(maintenance.data?.items ?? [])].sort(compareMachinesByCode);
  const serverTime = broken.data?.serverTime ?? maintenance.data?.serverTime ?? summary.data?.serverTime ?? new Date().toISOString();
  const [owners, setOwners] = React.useState<{ id: string; role: string; user: { name: string | null; email: string } }[]>([]);
  React.useEffect(() => { if (tab !== 'owners') return; void apiRequest<typeof owners>('/users/owners', { headers: { authorization: `Bearer ${session.accessToken}` } }, API_URL).then(setOwners).catch(() => setOwners([])); }, [tab, session.accessToken]);
  const stats = summary.data;
  return <div className="dashboard-page grid gap-6">
    <div className="dashboard-toolbar"><div><p className="text-xs font-semibold uppercase tracking-[.16em] text-sky-800">Operations overview</p><h2 className="mt-1 text-2xl font-bold">Owner dashboard</h2><p className="text-sm text-slate-500">Live machine status and maintenance activity</p></div><label className="grid gap-1 text-sm font-semibold text-slate-600">Site<select aria-label="Select site" value={siteId} onChange={(e) => setSiteId(e.target.value)} className="min-w-48 rounded-lg border bg-white p-2"><option value="">All sites</option>{sites.data?.map((site) => <option key={site.id} value={site.id}>{site.name} ({site.code})</option>)}</select></label></div>
    <nav aria-label="Dashboard pages" className="dashboard-subnav">{(['overview', 'alerts', 'tickets', 'owners'] as const).map((item) => <button key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => setTab(item)} className="dashboard-subnav__button capitalize">{item}</button>)}</nav>
    {tab === 'overview' && <>
      <div className="dashboard-stats">{[['RUNNING', 'Running', stats?.running, 'bg-emerald-600'], ['BROKEN', 'Broken', stats?.broken, 'bg-red-600'], ['UNDER_MAINTENANCE', 'Under maintenance', stats?.underMaintenance, 'bg-orange-500']].map(([status, label, value, color]) => <button key={String(status)} type="button" onClick={() => setOpenedStatus(status as 'RUNNING' | 'BROKEN' | 'UNDER_MAINTENANCE')} aria-label={`Open ${String(label).toLowerCase()} machines`} className={`dashboard-stat rounded-2xl p-5 text-left text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg ${String(color)}`}><p className="text-sm font-semibold text-white/90">{label}</p><p className="mt-3 text-3xl font-bold">{summary.isLoading ? '…' : value ?? '—'}</p><p className="mt-1 text-xs text-white/80">View machines</p></button>)}</div>
      {openedStatus && (() => { const result = openedStatus === 'RUNNING' ? running.data : openedStatus === 'BROKEN' ? broken.data : maintenance.data; const loading = openedStatus === 'RUNNING' ? running.isLoading : openedStatus === 'BROKEN' ? broken.isLoading : maintenance.isLoading; const title = openedStatus === 'UNDER_MAINTENANCE' ? 'Under maintenance' : openedStatus === 'BROKEN' ? 'Broken machines' : 'Running machines'; return <section className="dashboard-section"><div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">{title}</h3><button type="button" className="rounded border px-3 py-1 text-sm" onClick={() => setOpenedStatus(null)}>Close</button></div>{loading ? <p>Loading machines…</p> : result?.items.length ? <div className="grid gap-3 md:grid-cols-2">{result.items.map((machine) => <MachineCard key={machine.id} machine={machine} serverTime={result.serverTime} onOpen={() => setSelected(machine)} />)}</div> : <p className="text-sm text-slate-500">No machines in this status.</p>}</section>; })()}
      <section className="dashboard-section"><h3 className="mb-3 font-semibold">By site</h3><div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left text-sm"><thead><tr className="border-b text-slate-500"><th className="p-2">Site</th><th>Running</th><th>Broken</th><th>Maintenance</th><th>Open tickets</th></tr></thead><tbody>{sites.data?.map((site) => <tr key={site.id} className="border-b last:border-0"><td className="p-2 font-medium">{site.name} <span className="text-slate-500">{site.code}</span></td><td>{site.running}</td><td>{site.broken}</td><td>{site.underMaintenance}</td><td>{site.openTickets}</td></tr>)}</tbody></table></div>{sites.isLoading && <p>Loading sites…</p>}</section>
      <div className="grid gap-5 xl:grid-cols-2"><section className="dashboard-section"><div className="mb-3 flex items-center justify-between"><h3 className="font-semibold text-red-800">Broken machines</h3><span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-bold text-red-800">{broken.data?.items.length ?? 0}</span></div><div className="grid gap-3">{broken.data?.items.slice().sort(compareMachinesByCode).map((machine) => <MachineCard key={machine.id} machine={machine} serverTime={broken.data!.serverTime} onOpen={() => setSelected(machine)} />)}</div>{broken.isLoading && <p>Loading machines…</p>}</section><section className="dashboard-section"><div className="mb-3 flex items-center justify-between"><h3 className="font-semibold text-amber-800">Under maintenance</h3><span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900">{maintenance.data?.items.length ?? 0}</span></div><div className="grid gap-3">{maintenance.data?.items.slice().sort(compareMachinesByCode).map((machine) => <MachineCard key={machine.id} machine={machine} serverTime={maintenance.data!.serverTime} onOpen={() => setSelected(machine)} />)}</div>{maintenance.isLoading && <p>Loading machines…</p>}</section></div>
    </>}
    {tab === 'alerts' && <Alerts token={session.accessToken} />}
    {tab === 'tickets' && <TicketHistory token={session.accessToken} siteCode={sites.data?.find((site) => site.id === siteId)?.code} />}
    {tab === 'owners' && <section className="dashboard-section"><h3 className="mb-3 text-lg font-semibold">Organization owners</h3><div className="grid gap-3 sm:grid-cols-2">{owners.map((owner) => <article key={owner.id} className="rounded-lg border border-slate-200 bg-white p-4"><b>{owner.user.name || owner.user.email}</b><p className="text-sm text-slate-500">{owner.user.email} · Owner</p></article>)}</div><p className="mt-3 text-xs text-slate-500">Use the Approvals page to request owner or billing changes.</p></section>}
    {selected && <MachineDetail machine={selected} onClose={() => setSelected(null)} />}
  </div>;
}
