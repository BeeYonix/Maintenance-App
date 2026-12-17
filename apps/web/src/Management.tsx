import React from 'react';
import { apiRequest } from '@maintenance/api-client';
import type { WorkflowSettings } from '@maintenance/shared';
import { OwnerDashboard } from './OwnerDashboard';
import { AdminWorkspace, ApprovalInbox, BillingWorkspace } from './Governance';
import { OrganizationBranding as OrganizationBrandingPanel } from './OrganizationBranding';
import { MemberPhoneEditor } from './MemberPhoneEditor';
import { InviteUserPanel } from './InviteUserPanel';
import { InvitationHistory, type TeamInvitation } from './InvitationHistory';
import { copyQrIdentifier, downloadMachineLabels } from './asset-labels';
import './team-invite.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';
type Session = { accessToken: string; refreshToken: string };
type Site = { id: string; name: string; code: string };
type Member = { id: string; role: string; active: boolean; allSites: boolean; user: { name: string | null; email: string; phone: string | null }; sites: { site: Site }[] };
type Invite = TeamInvitation;
type Category = { id: string; name: string; code: string };
type Asset = { id: string; name: string; machineCode: string | null; capacitySize: string | null; installationYear: number | null; make: string | null; operationDetails: string | null; description: string | null; qrCodeValue: string; status: string; site: Site; category: Category | null };
type SettingsResponse = { settings: Record<string, unknown>; effective: WorkflowSettings };
type Tab = 'dashboard' | 'running' | 'broken' | 'maintenance' | 'alerts' | 'tickets' | 'owners' | 'sites' | 'users' | 'assets' | 'settings' | 'organization' | 'approvals' | 'billing' | 'admin';
type Branding = { name: string; hasLogo: boolean; logoVersion: string | null; canEdit: boolean };

export function Management({ session, role, onSignOut }: { session: Session; role: 'OWNER' | 'SITE_MANAGER'; onSignOut: () => void }) {
  const factoryHead = role === 'SITE_MANAGER';
  const [tab, setTab] = React.useState<Tab>('dashboard');
  const [sites, setSites] = React.useState<Site[]>([]);
  const [members, setMembers] = React.useState<Member[]>([]);
  const [invites, setInvites] = React.useState<Invite[]>([]);
  const [assets, setAssets] = React.useState<Asset[]>([]);
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [settings, setSettings] = React.useState<SettingsResponse | null>(null);
  const [branding, setBranding] = React.useState<Branding | null>(null);
  const [logoUrl, setLogoUrl] = React.useState('');
  const [logoRevision, setLogoRevision] = React.useState(0);
  const [selectedSite, setSelectedSite] = React.useState('');
  const [ownerSiteId, setOwnerSiteId] = React.useState('');
  const [siteSettings, setSiteSettings] = React.useState<SettingsResponse | null>(null);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [assetFilter, setAssetFilter] = React.useState('All');
  const [assetSearch, setAssetSearch] = React.useState('');
  const [userFilter, setUserFilter] = React.useState('All');
  const [assetPage, setAssetPage] = React.useState(0);
  const [userPage, setUserPage] = React.useState(0);
  const [inviteOpen, setInviteOpen] = React.useState(false);

  async function request<T>(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${session.accessToken}`);
    return apiRequest<T>(path, { ...init, headers }, API_URL);
  }

  async function load() {
    try {
      setError('');
      if (tab === 'sites') setSites(await request<Site[]>('/sites'));
      if (tab === 'users') {
        const [users, invitations] = await Promise.all([request<Member[]>('/users'), request<Invite[]>('/invitations')]);
        setMembers(users); setInvites(invitations);
      }
      if (tab === 'assets') {
        const [rows, cats, siteRows] = await Promise.all([request<Asset[]>('/assets'), request<Category[]>('/asset-categories'), request<Site[]>('/sites')]);
        setAssets(rows); setCategories(cats); setSites(siteRows);
      }
      if (tab === 'settings') {
        const [orgSettings, siteRows] = await Promise.all([request<SettingsResponse>('/organization/settings'), request<Site[]>('/sites')]);
        setSettings(orgSettings); setSites(siteRows);
        if (!selectedSite && siteRows[0]) setSelectedSite(siteRows[0].id);
      }
      if (tab === 'organization') setBranding(await request<Branding>('/organization/branding'));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load this page'); }
  }

  React.useEffect(() => { void load(); }, [tab, session.accessToken]);
  React.useEffect(() => { void request<Site[]>('/sites').then(setSites).catch(() => undefined); }, [session.accessToken]);
  React.useEffect(() => { void request<Branding>('/organization/branding').then(setBranding).catch(() => undefined); }, [session.accessToken]);
  React.useEffect(() => { const timer = window.setInterval(() => { void request<Branding>('/organization/branding').then(setBranding).catch(() => undefined); }, 30_000); return () => window.clearInterval(timer); }, [session.accessToken]);
  React.useEffect(() => {
    let active = true; let objectUrl = '';
    if (!branding?.hasLogo) { setLogoUrl(''); return; }
    setLogoUrl('');
    void fetch(`${API_URL}/organization/branding/logo?v=${branding.logoVersion ?? ''}`, { headers: { authorization: `Bearer ${session.accessToken}` } }).then((response) => {
      if (!response.ok) throw new Error('Could not load organization logo');
      return response.blob();
    }).then((blob) => { if (active) { objectUrl = URL.createObjectURL(blob); setLogoUrl(objectUrl); } }).catch(() => undefined);
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [branding?.hasLogo, branding?.logoVersion, session.accessToken, logoRevision]);
  React.useEffect(() => {
    if (tab !== 'settings' || !selectedSite) return;
    void request<SettingsResponse>(`/sites/${selectedSite}/settings`).then(setSiteSettings).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not load site settings'));
  }, [tab, selectedSite, session.accessToken]);

  async function submit(event: React.FormEvent<HTMLFormElement>, action: (form: FormData) => Promise<void>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await action(new FormData(event.currentTarget)); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Request failed'); }
    finally { setBusy(false); }
  }

  async function removeItem(kind: 'site' | 'asset', id: string, name: string) {
    const message = kind === 'site'
      ? `Delete site "${name}"? This is only possible when it has no assets or ticket history.`
      : `Delete asset "${name}"? This is only possible when it has no ticket history.`;
    if (!window.confirm(message)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await request(`/${kind === 'site' ? 'sites' : 'assets'}/${id}`, { method: 'DELETE' });
      if (kind === 'site' && ownerSiteId === id) setOwnerSiteId('');
      setNotice(`${kind === 'site' ? 'Site' : 'Asset'} deleted.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete item'); }
    finally { setBusy(false); }
  }

  async function downloadLabels(selected: Asset[]) {
    setBusy(true); setError(''); setNotice('');
    try { await downloadMachineLabels(selected); setNotice(`${selected.length} machine QR label${selected.length === 1 ? '' : 's'} downloaded.`); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not generate QR labels'); }
    finally { setBusy(false); }
  }

  async function copyIdentifier(value: string) {
    setError(''); setNotice('');
    try { await copyQrIdentifier(value); setNotice('Machine QR identifier copied.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not copy QR identifier'); }
  }

  const visibleMembers = members.filter((member) => !ownerSiteId || member.allSites || member.sites.some(({site}) => site.id === ownerSiteId)).filter((member) => userFilter === 'All' || ({Owners:'OWNER',Admins:'ADMIN','Site managers':'SITE_MANAGER',Supervisors:'SUPERVISOR',Technicians:'TECHNICIAN'} as Record<string,string>)[userFilter] === member.role);
  const visibleAssets = assets.filter((asset) => (!ownerSiteId || asset.site.id === ownerSiteId) && (!assetSearch || `${asset.name} ${asset.machineCode ?? ``} ${asset.qrCodeValue}`.toLowerCase().includes(assetSearch.toLowerCase())) && (assetFilter === 'All' || assetFilter.startsWith('category:') && asset.category?.id === assetFilter.slice(9) || assetFilter === 'Maintenance' && asset.status === 'UNDER_MAINTENANCE' || asset.status === assetFilter.toUpperCase()));
  return <main className="owner-shell management-page">
    <aside className="owner-sidebar"><div className="owner-brand">{logoUrl && <img src={logoUrl} alt="Organization logo" /> }<strong>{branding?.name ?? 'Maintenance Hub'}</strong></div><nav aria-label="Management pages">{(['dashboard', 'alerts', 'tickets', 'sites', 'assets', 'users', 'owners', 'approvals', 'settings', 'organization', 'billing', 'admin'] as const).filter((item) => factoryHead ? ['dashboard', 'alerts', 'tickets', 'assets', 'users'].includes(item) : item !== 'organization' || branding?.canEdit).map((item) => <button key={item} onClick={() => setTab(item)} className={tab === item || item === 'dashboard' && (tab === 'running' || tab === 'broken' || tab === 'maintenance') ? 'active' : ''}>{item === 'settings' ? 'Settings' : item === 'organization' ? 'Organization' : item === 'admin' ? 'System Admin' : item === 'billing' ? 'Billing' : item === 'approvals' ? 'Approvals' : item}</button>)}</nav><div className="owner-sidebar-foot"><span>{factoryHead ? 'Factory head workspace' : 'Organization workspace'}</span><button onClick={onSignOut}>Sign out</button></div></aside>
    <div className="owner-main">
      {error && <p role="alert" className="mb-4 rounded bg-red-50 p-3 text-red-800">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
      {inviteOpen && <InviteUserPanel sites={sites} factoryHead={factoryHead} busy={busy} onClose={() => setInviteOpen(false)} onSend={async (input) => { setBusy(true); try { await request('/invitations', { method: 'POST', body: JSON.stringify(input) }); setNotice('Invitation sent to WhatsApp.'); await load(); } finally { setBusy(false); } }} />}
      {(['dashboard', 'running', 'broken', 'maintenance', 'alerts', 'tickets', 'owners'] as const).includes(tab as 'dashboard') && <OwnerDashboard token={session.accessToken} view={tab as 'dashboard' | 'running' | 'broken' | 'maintenance' | 'alerts' | 'tickets' | 'owners'} onNavigate={(view) => setTab(view)} siteId={ownerSiteId} setSiteId={setOwnerSiteId} />}
      {tab === 'organization' && branding?.canEdit && <OrganizationBrandingPanel token={session.accessToken} branding={branding} logoUrl={logoUrl} onUpdated={(value) => { setBranding(value); setLogoRevision((revision) => revision + 1); }} />}
      {tab === 'sites' && !factoryHead && <section><h2 className="mb-4 text-lg font-semibold">Sites</h2><form className="mb-6 grid gap-3 sm:grid-cols-3" onSubmit={(event) => void submit(event, async (form) => { await request('/sites', { method: 'POST', body: JSON.stringify({ name: form.get('name'), code: form.get('code') }) }); setNotice('Site created.'); })}><input className="rounded border p-3" name="name" placeholder="Site name" required/><input className="rounded border p-3" name="code" placeholder="Site code" required/><button disabled={busy} className="rounded bg-sky-800 p-3 text-white">Add site</button></form><div className="grid gap-3 md:grid-cols-2">{sites.map((site) => <article key={site.id} className="rounded border p-4"><div className="flex items-center justify-between gap-3"><div><b>{site.name}</b><span className="ml-2 text-sm text-slate-500">{site.code}</span></div><button type="button" disabled={busy} className="owner-delete-button" onClick={() => void removeItem('site', site.id, site.name)}>Remove</button></div></article>)}</div></section>}
      {tab === 'users' && <section className="owner-directory"><div className="owner-heading"><div><h1>Users</h1><p>People and the sites they can access</p></div><button className="owner-button owner-button--yellow" onClick={() => setInviteOpen(true)}>Invite user</button></div><div className="owner-filters">{(factoryHead ? ['All','Supervisors','Technicians'] : ['All','Owners','Admins','Site managers','Supervisors','Technicians']).map((label) => <button key={label} className={userFilter === label ? 'active' : ''} onClick={() => { setUserFilter(label); setUserPage(0); }}>{label}</button>)}</div><div className="owner-card owner-table-wrap"><table className="owner-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Sites</th><th>Status</th><th>Last active</th></tr></thead><tbody>{visibleMembers.slice(userPage*10,userPage*10+10).map((member) => <tr key={member.id}><td>{member.user.name || member.user.email}</td><td>{member.user.email}</td><td><span className="owner-badge owner-badge--muted">{member.role.replaceAll('_',' ')}</span></td><td>{member.allSites ? 'All sites' : member.sites.map(({site}) => site.name).join(', ') || '--'}</td><td><span className={`owner-badge owner-badge--${member.active ? "green" : "muted"}`}>{member.active ? "Active" : "Inactive"}</span></td><td>--</td></tr>)}</tbody></table></div><div className="owner-pagination"><small>Showing {Math.max(0,Math.min(10,visibleMembers.length-userPage*10))} of {visibleMembers.length} users</small><div><button disabled={userPage===0} onClick={() => setUserPage(userPage-1)}>Previous</button><button disabled={(userPage+1)*10>=visibleMembers.length} onClick={() => setUserPage(userPage+1)}>Next</button></div></div><p className="owner-muted">Removing or demoting an owner needs approval from another owner.</p>{!factoryHead && <details id="owner-user-tools" className="owner-legacy-tools"><summary>Manage user phone numbers</summary><div><h2 className="mb-4 text-lg font-semibold">Users</h2><div className="grid gap-3">{members.map((member) => <article key={member.id} className="rounded border p-4"><b>{member.user.name || member.user.email}</b><div className="text-sm text-slate-600">{member.user.email} Â· {member.role}</div><div className="mt-1 text-xs text-slate-500">{member.allSites ? 'All sites' : member.sites.map(({ site }) => site.name).join(', ')}</div>{['TECHNICIAN', 'SUPERVISOR'].includes(member.role) && branding?.canEdit && <MemberPhoneEditor membershipId={member.id} phone={member.user.phone} token={session.accessToken} />}</article>)}</div></div><div><h2 className="mb-4 text-lg font-semibold">Legacy email invitation for admin roles</h2><p className="mb-3 text-sm text-slate-600">Factory heads, supervisors and technicians are invited through WhatsApp above. Owner changes use Approvals.</p><form className="grid gap-3" onSubmit={(event) => void submit(event, async (form) => { const role = String(form.get('role')); const body = { email: String(form.get('email')), role, siteIds: factoryHead ? sites.map(site => site.id) : form.getAll('siteIds').map(String) }; await request('/invitations', { method: 'POST', body: JSON.stringify(body) }); setNotice('Invitation sent.'); })}><input className="rounded border p-3" type="email" name="email" placeholder="Email" required/><select name="role" className="rounded border p-3">{(factoryHead ? ['TECHNICIAN','SUPERVISOR'] : ['ADMIN','VIEWER']).map((role) => <option key={role}>{role === 'SITE_MANAGER' ? 'FACTORY_HEAD' : role}</option>)}</select><fieldset className="grid gap-2 rounded border p-3"><legend className="px-1 text-sm">Site assignment (admins with no sites get all sites)</legend>{!factoryHead && sites.map((site) => <label key={site.id} className="flex gap-2 text-sm"><input type="checkbox" name="siteIds" value={site.id}/>{site.name} ({site.code})</label>)}</fieldset><button disabled={busy} className="rounded bg-sky-800 p-3 text-white">Send invitation</button></form><h3 className="mb-2 mt-6 font-semibold">Invitations</h3><div className="grid gap-2">{invites.map((invite) => <div key={invite.id} className="rounded border p-3 text-sm">{invite.email} Â· {invite.role} Â· {invite.acceptedAt ? 'Accepted' : new Date(invite.expiresAt).toLocaleDateString()}</div>)}</div></div></details>}<InvitationHistory invitations={invites} sites={sites} busy={busy} onResend={async (id) => { setBusy(true); try { await request(`/invitations/${id}/resend`, { method: 'POST' }); setNotice('Invitation resent on WhatsApp.'); await load(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not resend invitation'); } finally { setBusy(false); } }} /></section>}
      {tab === 'assets' && <section className="owner-directory"><div className="owner-heading"><div><h1>Assets</h1><p>Machines and equipment across all factories</p></div><div className="owner-heading-actions"><button className="owner-button owner-button--yellow" disabled={busy || !assets.length} onClick={() => void downloadLabels(assets)}>Download all machine QR labels</button><select className="owner-select" value={ownerSiteId} onChange={(event) => setOwnerSiteId(event.target.value)}><option value="">All factories</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select><button className="owner-button" onClick={() => { const tools = document.querySelector<HTMLDetailsElement>("#owner-asset-tools"); tools?.setAttribute("open", ""); tools?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Import Excel</button><button className="owner-button owner-button--yellow" onClick={() => document.querySelector<HTMLDetailsElement>("#owner-asset-tools")?.setAttribute("open", "")}>Add asset</button></div></div><div className="owner-filters">{['All','Running','Broken','Maintenance'].map((label) => <button key={label} className={assetFilter === label ? 'active' : ''} onClick={() => { setAssetFilter(label); setAssetPage(0); }}>{label}</button>)}</div><div className="owner-filter-fields"><input aria-label="Search asset" placeholder="Search name or code" value={assetSearch} onChange={(event) => { setAssetSearch(event.target.value); setAssetPage(0); }}/><select aria-label="Category" onChange={(event) => { setAssetFilter(event.target.value || 'All'); setAssetPage(0); }}><option value="">Category</option>{categories.map((category) => <option key={category.id} value={`category:${category.id}`}>{category.name}</option>)}</select></div><div className="owner-card owner-table-wrap"><table className="owner-table"><thead><tr><th>Name</th><th>Code</th><th>Category</th><th>Site</th><th>Status</th><th>QR label</th><th>Actions</th></tr></thead><tbody>{visibleAssets.slice(assetPage*10,assetPage*10+10).map((asset) => <tr key={asset.id}><td>{asset.name}</td><td>{asset.machineCode || asset.qrCodeValue.slice(-8)}</td><td>{asset.category?.name || '--'}</td><td>{asset.site.name}</td><td><span className={`owner-badge owner-badge--${asset.status==='RUNNING'?'green':asset.status==='BROKEN'?'red':'orange'}`}>{asset.status.replaceAll('_',' ')}</span></td><td><button className="owner-button" onClick={() => void downloadLabels([asset])}>Download QR</button> <button className="owner-button" onClick={() => void copyIdentifier(asset.qrCodeValue)}>Copy QR ID</button></td><td><button type="button" disabled={busy} className="owner-delete-button" onClick={() => void removeItem('asset', asset.id, asset.name)}>Remove</button></td></tr>)}</tbody></table></div><div className="owner-pagination"><small>Page {assetPage+1} / {visibleAssets.length} matching assets</small><div><button disabled={assetPage===0} onClick={() => setAssetPage(assetPage-1)}>Previous</button><button disabled={(assetPage+1)*10>=visibleAssets.length} onClick={() => setAssetPage(assetPage+1)}>Next</button></div></div><details id="owner-asset-tools" className="owner-legacy-tools"><summary>Add assets, import Excel or CSV, and manage categories</summary><h2 className="mb-4 text-lg font-semibold">Assets</h2><div className="grid gap-8 lg:grid-cols-2"><div><h3 className="mb-3 font-medium">Add asset</h3><form className="grid gap-3" onSubmit={(event) => void submit(event, async (form) => { const categoryId = String(form.get('categoryId') || ''); const body = { siteCode: form.get('siteCode'), name: form.get('name'), description: form.get('description') || undefined, ...(categoryId ? { categoryId } : {}) }; await request('/assets', { method: 'POST', body: JSON.stringify(body) }); setNotice('Asset created with a QR identifier.'); })}><select className="rounded border p-3" name="siteCode" required><option value="">Choose a site</option>{sites.map((site) => <option key={site.id} value={site.code}>{site.name}</option>)}</select><input className="rounded border p-3" name="name" placeholder="Asset name" required/><input className="rounded border p-3" name="description" placeholder="Description"/><select className="rounded border p-3" name="categoryId"><option value="">No category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select><button disabled={busy} className="rounded bg-sky-800 p-3 text-white">Create asset</button></form><h3 className="mb-3 mt-8 font-medium">Import machines from Excel or CSV</h3><p className="mb-2 text-sm text-slate-600">Upload the unitwise workbook with tabs u-1, u-2, etc. Each tab must have the machine name in column B and Code No in column D. The unit number must match a factory such as Factory No 1 or site code 001. The older site_code,name CSV format also works.</p><form className="flex flex-wrap gap-3" onSubmit={(event) => void submit(event, async (form) => { const file = form.get('file'); if (!(file instanceof File)) throw new Error('Choose a CSV or Excel file'); const body = new FormData(); body.append('file', file); const result = await request<{ created: number; errors: { sheet?: string; row: number; message: string }[] }>(file.name.toLowerCase().endsWith('.xlsx') ? '/assets/import-excel' : '/assets/import', { method: 'POST', body }); setNotice(`${result.created} assets imported${result.errors.length ? `; ${result.errors.length} row errors: ${result.errors.map((e) => `${e.sheet ? `${e.sheet}, ` : ``}row ${e.row}: ${e.message}`).join('; ')}` : '.'}`); })}><input className="min-w-0 flex-1 rounded border p-3" type="file" name="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required/><button disabled={busy} className="rounded bg-sky-800 px-4 py-3 text-white">Import</button></form>{!factoryHead && <><h3 className="mb-3 mt-8 font-medium">Add category</h3><form className="grid gap-3 sm:grid-cols-3" onSubmit={(event) => void submit(event, async (form) => { await request('/asset-categories', { method: 'POST', body: JSON.stringify({ name: form.get('name'), code: form.get('code') }) }); setNotice('Category created.'); })}><input className="rounded border p-3" name="name" placeholder="Category" required/><input className="rounded border p-3" name="code" placeholder="Code" required/><button className="rounded border p-3">Add category</button></form></>}</div><div className="owner-asset-scroll-list">{assets.map((asset) => <article key={asset.id} className="rounded border p-4"><div className="flex justify-between gap-2"><b className="min-w-0 break-words">{asset.name}</b><span className="shrink-0 text-xs text-slate-500">{asset.status}</span></div><p className="text-sm text-slate-600">{asset.machineCode ? `${asset.machineCode} - ` : ``}{asset.site.name} Â· {asset.category?.name ?? 'Uncategorized'}</p><div className="flex flex-wrap items-center justify-between gap-2"><code className="min-w-0 break-all text-xs">{asset.qrCodeValue}</code><button type="button" disabled={busy} className="owner-button" onClick={() => void downloadLabels([asset])}>Download QR</button><button type="button" disabled={busy} className="owner-delete-button" onClick={() => void removeItem('asset', asset.id, asset.name)}>Remove</button></div></article>)}</div></div></details></section>}
      {tab === 'settings' && <section><h2 className="mb-4 text-lg font-semibold">Workflow Settings</h2>{settings && <><h3 className="mb-3 font-medium">Organization defaults</h3><form className="grid gap-4 md:grid-cols-2" onSubmit={(event) => void submit(event, async (form) => { const customLabels = JSON.parse(String(form.get('customLabels') || '{}')) as Record<string, string>; const body = { acceptTimeoutSeconds: Number(form.get('acceptTimeoutSeconds')), requirePhoto: true, requireSupervisorClose: form.has('requireSupervisorClose'), etaOverrunAlerts: form.has('etaOverrunAlerts'), crossSiteFallback: form.has('crossSiteFallback'), ownerApprovalRequired: form.has('ownerApprovalRequired'), ownerApprovalThreshold: Number(form.get('ownerApprovalThreshold')), customLabels }; await request('/organization/settings', { method: 'PATCH', body: JSON.stringify(body) }); setNotice('Organization settings saved.'); })}><label className="grid gap-1 text-sm">Accept timeout (seconds)<input className="rounded border p-3" type="number" name="acceptTimeoutSeconds" min="1" defaultValue={settings.effective.acceptTimeoutSeconds}/></label>{(['requireSupervisorClose','etaOverrunAlerts','crossSiteFallback','ownerApprovalRequired'] as const).map((key) => <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" name={key} defaultChecked={settings.effective[key]}/>{key}</label>)}<label className="grid gap-1 text-sm">Owner approval threshold<input className="rounded border p-3" type="number" name="ownerApprovalThreshold" min="0" defaultValue={settings.effective.ownerApprovalThreshold}/></label><label className="grid gap-1 text-sm md:col-span-2">Custom labels (JSON)<input className="rounded border p-3" name="customLabels" defaultValue={JSON.stringify(settings.effective.customLabels)}/></label><button disabled={busy} className="rounded bg-sky-800 p-3 text-white md:col-span-2">Save organization defaults</button></form><h3 className="mb-3 mt-8 font-medium">Site overrides</h3><select className="mb-4 rounded border p-3" value={selectedSite} onChange={(event) => setSelectedSite(event.target.value)}>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>{siteSettings && <form className="grid gap-4 md:grid-cols-2" onSubmit={(event) => void submit(event, async (form) => { const body: Record<string, unknown> = {}; const seconds = String(form.get('acceptTimeoutSeconds') || ''); body.acceptTimeoutSeconds = seconds ? Number(seconds) : null; for (const key of ['requireSupervisorClose','etaOverrunAlerts','crossSiteFallback','ownerApprovalRequired']) { const value = String(form.get(key)); body[key] = value === 'inherit' ? null : value === 'true'; } const threshold = String(form.get('ownerApprovalThreshold') || ''); body.ownerApprovalThreshold = threshold ? Number(threshold) : null; const labels = String(form.get('customLabels') || ''); body.customLabels = labels ? JSON.parse(labels) as Record<string, string> : null; await request(`/sites/${selectedSite}/settings`, { method: 'PATCH', body: JSON.stringify(body) }); setNotice('Site overrides saved.'); })}><label className="grid gap-1 text-sm">Accept timeout<input className="rounded border p-3" type="number" name="acceptTimeoutSeconds" min="1" placeholder="Inherit" defaultValue={siteSettings.settings.acceptTimeoutSeconds as number | undefined}/></label>{(['requireSupervisorClose','etaOverrunAlerts','crossSiteFallback','ownerApprovalRequired'] as const).map((key) => <label key={key} className="grid gap-1 text-sm">{key}<select className="rounded border p-3" name={key} defaultValue={String(siteSettings.settings[key] ?? 'inherit')}><option value="inherit">Inherit</option><option value="true">On</option><option value="false">Off</option></select></label>)}<label className="grid gap-1 text-sm">Owner approval threshold<input className="rounded border p-3" type="number" name="ownerApprovalThreshold" min="0" placeholder="Inherit" defaultValue={siteSettings.settings.ownerApprovalThreshold as number | undefined}/></label><label className="grid gap-1 text-sm">Custom labels JSON<input className="rounded border p-3" name="customLabels" defaultValue={siteSettings.settings.customLabels ? JSON.stringify(siteSettings.settings.customLabels) : ''}/></label><button disabled={busy} className="rounded bg-sky-800 p-3 text-white md:col-span-2">Save site overrides</button><p className="text-sm text-slate-600 md:col-span-2">Effective acceptance timeout: {siteSettings.effective.acceptTimeoutSeconds}s</p></form>}</>}</section>}
      {tab === 'approvals' && <ApprovalInbox session={session}/>}
      {tab === 'billing' && <BillingWorkspace session={session}/>}
      {tab === 'admin' && <AdminWorkspace session={session}/>}
    </div>
  </main>;
}
