import React from 'react';
import { apiRequest } from '@maintenance/api-client';
import type { WorkflowSettings } from '@maintenance/shared';
import { OwnerDashboard } from './OwnerDashboard';
import { AdminWorkspace, ApprovalInbox, BillingWorkspace } from './Governance';
import { OrganizationBranding as OrganizationBrandingPanel } from './OrganizationBranding';
import { MemberPhoneEditor } from './MemberPhoneEditor';
import { AssetDialog, type AssetDialogMode } from './AssetDialog';
import { WorkflowSettingsPanel } from './WorkflowSettingsPanel';
import { LikelyCausesPanel } from './LikelyCausesPanel';
import { RemovalDialog, type RemovalTarget } from './RemovalDialog';
import { InviteUserPanel } from './InviteUserPanel';
import { ResetStaffPasswordDialog } from './ResetStaffPasswordDialog';
import { copyQrIdentifier, downloadMachineLabels } from './asset-labels';
import './team-invite.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';
const unitName = (name: string) => name.replace(/\bFactory\s*(?:No\s*)?(\d+)\b/gi, 'Unit $1');
type Session = { accessToken: string; refreshToken: string };
type Site = { id: string; name: string; code: string };
type Member = { id: string; role: string; active: boolean; allSites: boolean; user: { name: string | null; email: string; phone: string | null }; sites: { site: Site }[] };
type Category = { id: string; name: string; code: string };
type Asset = { id: string; name: string; machineCode: string | null; capacitySize: string | null; installationYear: number | null; make: string | null; operationDetails: string | null; description: string | null; qrCodeValue: string; status: string; site: Site; category: Category | null };
type SettingsResponse = { settings: Record<string, unknown>; effective: WorkflowSettings };
type Tab = 'dashboard' | 'running' | 'broken' | 'maintenance' | 'alerts' | 'tickets' | 'owners' | 'sites' | 'users' | 'assets' | 'settings' | 'organization' | 'approvals' | 'billing' | 'admin';
type Branding = { name: string; hasLogo: boolean; logoVersion: string | null; canEdit: boolean };

function compareAssetsByCode(left: Asset, right: Asset): number {
  const leftCode = left.machineCode ?? '';
  const rightCode = right.machineCode ?? '';
  const leftNumber = leftCode.match(/(\d+)\s*$/);
  const rightNumber = rightCode.match(/(\d+)\s*$/);
  if (leftNumber && rightNumber) {
    const difference = Number(leftNumber[1]) - Number(rightNumber[1]);
    if (difference) return difference;
  } else if (leftNumber || rightNumber) {
    return leftNumber ? -1 : 1;
  }
  return leftCode.localeCompare(rightCode, undefined, { numeric: true }) || left.name.localeCompare(right.name);
}

export function Management({ session, role, onSignOut }: { session: Session; role: 'OWNER' | 'SITE_MANAGER'; onSignOut: () => void }) {
  const factoryHead = role === 'SITE_MANAGER';
  const [tab, setTab] = React.useState<Tab>('dashboard');
  const [sites, setSites] = React.useState<Site[]>([]);
  const [members, setMembers] = React.useState<Member[]>([]);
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
  const [resetTarget, setResetTarget] = React.useState<{ id: string; name: string } | null>(null);
  const [assetDialog, setAssetDialog] = React.useState<AssetDialogMode | null>(null);
  const [removalTarget, setRemovalTarget] = React.useState<RemovalTarget | null>(null);

  React.useEffect(() => {
    if (!/QR.*(copied|downloaded)/i.test(notice)) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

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
        const [users, siteRows] = await Promise.all([request<Member[]>('/users'), request<Site[]>('/sites')]);
        setMembers(users); setSites(siteRows);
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

  async function removeItem(target: RemovalTarget) {
    setBusy(true); setError(''); setNotice('');
    try {
      const resource = target.kind === 'site' ? 'sites' : target.kind === 'asset' ? 'assets' : 'users';
      await request(`/${resource}/${target.id}`, { method: 'DELETE' });
      if (target.kind === 'site' && ownerSiteId === target.id) setOwnerSiteId('');
      setNotice(`${target.kind === 'site' ? 'Factory' : target.kind === 'asset' ? 'Asset' : 'User'} removed.`);
      setRemovalTarget(null);
      await load();
    } catch (cause) { setRemovalTarget(null); setError(cause instanceof Error ? cause.message : 'Could not remove item'); }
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

  const visibleMembers = members.filter((member) => member.active).filter((member) => !ownerSiteId || member.allSites || member.sites.some(({site}) => site.id === ownerSiteId)).filter((member) => userFilter === 'All' || ({Owners:'OWNER',Admins:'ADMIN','Site managers':'SITE_MANAGER',Supervisors:'SUPERVISOR',Technicians:'TECHNICIAN'} as Record<string,string>)[userFilter] === member.role);
  const visibleAssets = assets.filter((asset) => (!ownerSiteId || asset.site.id === ownerSiteId) && (!assetSearch || `${asset.name} ${asset.machineCode ?? ``} ${asset.qrCodeValue}`.toLowerCase().includes(assetSearch.toLowerCase())) && (assetFilter === 'All' || assetFilter.startsWith('category:') && asset.category?.id === assetFilter.slice(9) || assetFilter === 'Maintenance' && asset.status === 'UNDER_MAINTENANCE' || asset.status === assetFilter.toUpperCase())).sort(compareAssetsByCode);
  return <main className="owner-shell management-page">
    <aside className="owner-sidebar"><div className="owner-brand"><img src="/breakdown-buddy.svg" alt="Breakdown Buddy logo" /><strong className="brand-name"><span>B</span>reakdown <span>B</span>uddy</strong></div><nav aria-label="Management pages">{(['dashboard', 'alerts', 'tickets', 'sites', 'assets', 'users', 'owners', 'approvals', 'settings', 'organization', 'billing', 'admin'] as const).filter((item) => factoryHead ? ['dashboard', 'alerts', 'tickets', 'assets', 'users'].includes(item) : item !== 'organization' || branding?.canEdit).map((item) => <button key={item} onClick={() => setTab(item)} className={tab === item || item === 'dashboard' && (tab === 'running' || tab === 'broken' || tab === 'maintenance') ? 'active' : ''}>{item === 'settings' ? 'Settings' : item === 'organization' ? 'Organization' : item === 'admin' ? 'System Admin' : item === 'billing' ? 'Billing' : item === 'approvals' ? 'Approvals' : item}</button>)}</nav><div className="owner-sidebar-foot"><span>{factoryHead ? 'Unit head workspace' : 'Organization workspace'}</span><button onClick={onSignOut}>Sign out</button></div></aside>
    <div className="owner-main">
      {removalTarget && <RemovalDialog target={removalTarget} busy={busy} onClose={() => setRemovalTarget(null)} onConfirm={() => void removeItem(removalTarget)} />}
      <header className="owner-organization-header">{logoUrl && <img src={logoUrl} alt="Organization logo" />}<span>{branding?.name ?? 'Organization workspace'}</span></header>
      {error && <p role="alert" className="mb-4 rounded bg-red-50 p-3 text-red-800">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
      {inviteOpen && <InviteUserPanel sites={sites} factoryHead={factoryHead} busy={busy} onClose={() => setInviteOpen(false)} onSend={async (input) => { setBusy(true); try { await request('/users/staff', { method: 'POST', body: JSON.stringify(input) }); setNotice('User account created.'); await load(); } finally { setBusy(false); } }} />}
      {resetTarget && <ResetStaffPasswordDialog name={resetTarget.name} busy={busy} onClose={() => setResetTarget(null)} onSave={async (password) => { setBusy(true); try { await request(`/users/${resetTarget.id}/password`, { method: 'PATCH', body: JSON.stringify({ password }) }); setNotice(`Password reset for ${resetTarget.name}.`); } finally { setBusy(false); } }} />}
      {(['dashboard', 'running', 'broken', 'maintenance', 'alerts', 'tickets', 'owners'] as const).includes(tab as 'dashboard') && <OwnerDashboard token={session.accessToken} view={tab as 'dashboard' | 'running' | 'broken' | 'maintenance' | 'alerts' | 'tickets' | 'owners'} onNavigate={(view) => setTab(view)} siteId={ownerSiteId} setSiteId={setOwnerSiteId} />}
      {tab === 'organization' && branding?.canEdit && <OrganizationBrandingPanel token={session.accessToken} branding={branding} logoUrl={logoUrl} onUpdated={(value) => { setBranding(value); setLogoRevision((revision) => revision + 1); }} />}
      {tab === 'sites' && !factoryHead && <section><h2 className="mb-4 text-lg font-semibold">Sites</h2><form className="mb-6 grid gap-3 sm:grid-cols-3" onSubmit={(event) => void submit(event, async (form) => { await request('/sites', { method: 'POST', body: JSON.stringify({ name: form.get('name'), code: form.get('code') }) }); setNotice('Site created.'); })}><input className="rounded border p-3" name="name" placeholder="Site name" required/><input className="rounded border p-3" name="code" placeholder="Site code" required/><button disabled={busy} className="rounded bg-sky-800 p-3 text-white">Add site</button></form><div className="grid gap-3 md:grid-cols-2">{sites.map((site) => <article key={site.id} className="rounded border p-4"><div className="flex items-center justify-between gap-3"><div><b>{unitName(site.name)}</b><span className="ml-2 text-sm text-slate-500">{site.code}</span></div><button type="button" disabled={busy} className="owner-delete-button" onClick={() => setRemovalTarget({ kind: 'site', id: site.id, name: site.name })}>Remove</button></div></article>)}</div></section>}
      {tab === 'users' && <section className="owner-directory"><div className="owner-heading"><div><h1>Users</h1><p>People and the sites they can access</p></div><button className="owner-button owner-button--yellow" onClick={() => setInviteOpen(true)}>Add user</button></div><div className="owner-filters">{(factoryHead ? ['All','Supervisors','Technicians'] : ['All','Owners','Admins','Site managers','Supervisors','Technicians']).map((label) => <button key={label} className={userFilter === label ? 'active' : ''} onClick={() => { setUserFilter(label); setUserPage(0); }}>{label}</button>)}</div><div className="owner-card owner-table-wrap"><table className="owner-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Sites</th><th>Status</th><th>Last active</th><th>Actions</th></tr></thead><tbody>{visibleMembers.slice(userPage*10,userPage*10+10).map((member) => <tr key={member.id}><td>{member.user.name || member.user.email}</td><td>{member.user.email}</td><td><span className="owner-badge owner-badge--muted">{member.role.replaceAll('_',' ')}</span></td><td>{member.allSites ? 'All sites' : member.sites.map(({site}) => site.name).join(', ') || '--'}</td><td><span className={`owner-badge owner-badge--${member.active ? "green" : "muted"}`}>{member.active ? "Active" : "Inactive"}</span></td><td>--</td><td>{member.active && ['SITE_MANAGER', 'SUPERVISOR', 'TECHNICIAN'].includes(member.role) && (!factoryHead || ['SUPERVISOR', 'TECHNICIAN'].includes(member.role) && !member.allSites && member.sites.length === 1 && member.sites[0]?.site.id === sites[0]?.id) && <button type="button" className="owner-reset-button" disabled={busy} onClick={() => setResetTarget({ id: member.id, name: member.user.name || member.user.email })}>Reset password</button>}{member.active && member.role !== 'OWNER' && (!factoryHead || ['SUPERVISOR', 'TECHNICIAN'].includes(member.role) && !member.allSites && member.sites.length === 1 && member.sites[0]?.site.id === sites[0]?.id) && <button type="button" className="owner-delete-button" disabled={busy} onClick={() => setRemovalTarget({ kind: 'user', id: member.id, name: member.user.name || member.user.email })}>Remove</button>}</td></tr>)}</tbody></table></div><div className="owner-pagination"><small>Showing {Math.max(0,Math.min(10,visibleMembers.length-userPage*10))} of {visibleMembers.length} users</small><div><button disabled={userPage===0} onClick={() => setUserPage(userPage-1)}>Previous</button><button disabled={(userPage+1)*10>=visibleMembers.length} onClick={() => setUserPage(userPage+1)}>Next</button></div></div><p className="owner-muted">Removing or demoting an owner needs approval from another owner.</p>{!factoryHead && <details id="owner-user-tools" className="owner-legacy-tools" onToggle={(event) => { const open = event.currentTarget.open; window.requestAnimationFrame(() => { const target = open ? document.getElementById("owner-user-tools") : document.querySelector(".owner-directory .owner-heading"); target?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); }); }}><summary>Manage user phone numbers</summary><div className="owner-phone-section"><p className="owner-phone-intro">Update supervisor and technician contact numbers for calls.</p><div className="owner-phone-list" role="region" aria-label="Supervisor and technician phone numbers" tabIndex={0}>{members.filter((member) => member.active && ['TECHNICIAN', 'SUPERVISOR'].includes(member.role)).map((member) => <article key={member.id} className="owner-phone-row"><div className="owner-phone-person"><div><strong>{member.user.name || member.user.email}</strong><span>{member.user.email}</span></div><span className="owner-badge owner-badge--muted">{member.role}</span></div><small>{member.allSites ? 'All units' : member.sites.map(({ site }) => site.name).join(', ') || 'No factory assigned'}</small>{branding?.canEdit && <MemberPhoneEditor membershipId={member.id} phone={member.user.phone} token={session.accessToken} />}</article>)}</div></div></details>}</section>}
      {tab === 'assets' && <section className="owner-directory">
        <div className="owner-heading">
          <div><h1>Assets</h1><p>Machines and equipment across all units</p></div>
          <div className="owner-heading-actions">
            <button className="owner-button owner-button--yellow" disabled={busy || !assets.length} onClick={() => void downloadLabels(assets)}>Download all machine QR labels</button>
            <select className="owner-select" value={ownerSiteId} onChange={(event) => { setOwnerSiteId(event.target.value); setAssetPage(0); }}><option value="">All units</option>{sites.map((site) => <option key={site.id} value={site.id}>{unitName(site.name)}</option>)}</select>
            <button className="owner-button" onClick={() => setAssetDialog('import')}>Import Excel</button>
            {!factoryHead && <button className="owner-button" onClick={() => setAssetDialog('category')}>Add category</button>}
            <button className="owner-button owner-button--yellow" onClick={() => setAssetDialog('add')}>Add asset</button>
          </div>
        </div>
        <div className="owner-filters">{['All','Running','Broken','Maintenance'].map((label) => <button key={label} className={assetFilter === label ? 'active' : ''} onClick={() => { setAssetFilter(label); setAssetPage(0); }}>{label}</button>)}</div>
        <div className="owner-filter-fields"><input aria-label="Search asset" placeholder="Search name or code" value={assetSearch} onChange={(event) => { setAssetSearch(event.target.value); setAssetPage(0); }}/><select aria-label="Category" onChange={(event) => { setAssetFilter(event.target.value || 'All'); setAssetPage(0); }}><option value="">Category</option>{categories.map((category) => <option key={category.id} value={`category:${category.id}`}>{category.name}</option>)}</select></div>
        <div className="owner-card owner-table-wrap"><table className="owner-table"><thead><tr><th>Code</th><th>Name</th><th>Category</th><th>Site</th><th>Status</th><th>QR label</th><th>Actions</th></tr></thead><tbody>{visibleAssets.slice(assetPage*10,assetPage*10+10).map((asset) => <tr key={asset.id}><td>{asset.machineCode || asset.qrCodeValue.slice(-8)}</td><td>{asset.name}</td><td>{asset.category?.name || '--'}</td><td>{unitName(asset.site.name)}</td><td><span className={`owner-badge owner-badge--${asset.status==='RUNNING'?'green':asset.status==='BROKEN'?'red':'orange'}`}>{asset.status.replaceAll('_',' ')}</span></td><td><button className="owner-button" onClick={() => void downloadLabels([asset])}>Download QR</button> <button className="owner-button" onClick={() => void copyIdentifier(asset.qrCodeValue)}>Copy QR ID</button></td><td><button type="button" disabled={busy} className="owner-delete-button" onClick={() => setRemovalTarget({ kind: 'asset', id: asset.id, name: asset.name })}>Remove</button></td></tr>)}</tbody></table></div>
        <div className="owner-pagination"><small>Page {assetPage+1} / {visibleAssets.length} matching assets</small><div><button disabled={assetPage===0} onClick={() => setAssetPage(assetPage-1)}>Previous</button><button disabled={(assetPage+1)*10>=visibleAssets.length} onClick={() => setAssetPage(assetPage+1)}>Next</button></div></div>
        {assetDialog && <AssetDialog mode={assetDialog} sites={sites} categories={categories} onClose={() => setAssetDialog(null)}
          onCreate={async (input) => { await request('/assets', { method: 'POST', body: JSON.stringify(input) }); setNotice('Asset added. Its QR label is ready.'); await load(); }}
          onImport={async (file) => { const body = new FormData(); body.append('file', file); const result = await request<{ created: number; errors: { sheet?: string; row: number; message: string }[] }>(file.name.toLowerCase().endsWith('.xlsx') ? '/assets/import-excel' : '/assets/import', { method: 'POST', body }); setNotice(`${result.created} machines imported${result.errors.length ? `; ${result.errors.length} rows need review: ${result.errors.map((item) => `${item.sheet ? `${item.sheet}, ` : ''}row ${item.row}: ${item.message}`).join('; ')}` : '.'}`); await load(); }}
          onCategory={async (input) => { await request('/asset-categories', { method: 'POST', body: JSON.stringify(input) }); setNotice('Category added.'); await load(); }} />}
      </section>}
      {tab === 'settings' && <WorkflowSettingsPanel settings={settings} sites={sites} selectedSite={selectedSite} siteSettings={siteSettings} busy={busy} onSelectSite={setSelectedSite}
        onSaveOrganization={async (form) => { setBusy(true); try { const customLabels = JSON.parse(String(form.get('customLabels') || '{}')) as Record<string, string>; const body = { acceptTimeoutSeconds: Number(form.get('acceptTimeoutSeconds')), requirePhoto: true, requireSupervisorClose: form.has('requireSupervisorClose'), etaOverrunAlerts: form.has('etaOverrunAlerts'), crossSiteFallback: form.has('crossSiteFallback'), ownerApprovalRequired: form.has('ownerApprovalRequired'), ownerApprovalThreshold: Number(form.get('ownerApprovalThreshold')), customLabels }; await request('/organization/settings', { method: 'PATCH', body: JSON.stringify(body) }); setNotice('Organization settings saved.'); await load(); } finally { setBusy(false); } }}
        onSaveSite={async (form) => { setBusy(true); try { const body: Record<string, unknown> = {}; const seconds = String(form.get('acceptTimeoutSeconds') || ''); body.acceptTimeoutSeconds = seconds ? Number(seconds) : null; for (const key of ['requireSupervisorClose','etaOverrunAlerts','crossSiteFallback','ownerApprovalRequired']) { const value = String(form.get(key)); body[key] = value === 'inherit' ? null : value === 'true'; } const threshold = String(form.get('ownerApprovalThreshold') || ''); body.ownerApprovalThreshold = threshold ? Number(threshold) : null; const labels = String(form.get('customLabels') || ''); body.customLabels = labels ? JSON.parse(labels) as Record<string, string> : null; await request('/sites/' + selectedSite + '/settings', { method: 'PATCH', body: JSON.stringify(body) }); setNotice('Factory settings saved.'); setSiteSettings(await request<SettingsResponse>('/sites/' + selectedSite + '/settings')); } finally { setBusy(false); } }} />}
      {tab === 'settings' && <LikelyCausesPanel token={session.accessToken} />}
      {tab === 'approvals' && <ApprovalInbox session={session}/>}
      {tab === 'billing' && <BillingWorkspace session={session}/>}
      {tab === 'admin' && <AdminWorkspace session={session}/>}
    </div>
  </main>;
}
