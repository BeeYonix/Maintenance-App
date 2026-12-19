import React from 'react';
import type { WorkflowSettings } from '@maintenance/shared';

type SettingsResponse = { settings: Record<string, unknown>; effective: WorkflowSettings };
type Site = { id: string; name: string; code: string };
const toggles = [
  ['requireSupervisorClose', 'Supervisor must close', 'Tickets close after the supervisor confirms the repair.'],
  ['etaOverrunAlerts', 'ETA overrun alerts', 'Alert owners when a repair passes its estimate.'],
  ['crossSiteFallback', 'Cross-factory fallback', 'Offer tickets to technicians at other factories.'],
  ['ownerApprovalRequired', 'Owner approval required', 'Require approval for owner and billing changes.'],
] as const;

export function WorkflowSettingsPanel({ settings, sites, selectedSite, siteSettings, busy, onSelectSite, onSaveOrganization, onSaveSite }: {
  settings: SettingsResponse | null;
  sites: Site[];
  selectedSite: string;
  siteSettings: SettingsResponse | null;
  busy: boolean;
  onSelectSite: (id: string) => void;
  onSaveOrganization: (form: FormData) => Promise<void>;
  onSaveSite: (form: FormData) => Promise<void>;
}) {
  const [error, setError] = React.useState('');
  async function save(event: React.FormEvent<HTMLFormElement>, action: (form: FormData) => Promise<void>) {
    event.preventDefault(); setError('');
    try { await action(new FormData(event.currentTarget)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save settings.'); }
  }
  return <section className="owner-settings-page">
    <div className="owner-heading"><div><h1>Workflow settings</h1><p>Choose how your team responds to and closes breakdown tickets.</p></div></div>
    {error && <p className="owner-settings-error" role="alert">{error}</p>}
    {settings && <div className="owner-settings-card">
      <div className="owner-settings-card-head"><div><h2>Organization defaults</h2><p>These apply across all factories unless a factory has an override.</p></div></div>
      <form onSubmit={(event) => void save(event, onSaveOrganization)}>
        <div className="owner-settings-grid">
          <label className="owner-settings-field">Accept timeout <small>Seconds a technician has to accept a ticket</small><input type="number" name="acceptTimeoutSeconds" min="1" defaultValue={settings.effective.acceptTimeoutSeconds} required /></label>
          <label className="owner-settings-field">Owner approval threshold <small>Other owners needed for approval</small><input type="number" name="ownerApprovalThreshold" min="0" defaultValue={settings.effective.ownerApprovalThreshold} required /></label>
        </div>
        <div className="owner-settings-toggle-grid">{toggles.map(([key, label, hint]) => <label className="owner-settings-toggle" key={key}><span><strong>{label}</strong><small>{hint}</small></span><input type="checkbox" name={key} defaultChecked={settings.effective[key]} /></label>)}</div>
        <details className="owner-settings-advanced"><summary>Advanced labels</summary><label className="owner-settings-field">Custom labels (JSON)<input name="customLabels" defaultValue={JSON.stringify(settings.effective.customLabels)} /></label></details>
        <div className="owner-settings-actions"><button className="owner-button owner-button--yellow" disabled={busy}>Save defaults</button></div>
      </form>
    </div>}
    <div className="owner-settings-card">
      <div className="owner-settings-card-head"><div><h2>Factory overrides</h2><p>Choose a factory, then set only the options that should differ from the organization defaults.</p></div><select aria-label="Select factory" value={selectedSite} onChange={(event) => onSelectSite(event.target.value)}>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select></div>
      {siteSettings && selectedSite && <form key={selectedSite} onSubmit={(event) => void save(event, onSaveSite)}>
        <div className="owner-settings-grid"><label className="owner-settings-field">Accept timeout <small>Leave blank to inherit</small><input type="number" name="acceptTimeoutSeconds" min="1" placeholder="Inherit" defaultValue={siteSettings.settings.acceptTimeoutSeconds as number | undefined} /></label><label className="owner-settings-field">Owner approval threshold <small>Leave blank to inherit</small><input type="number" name="ownerApprovalThreshold" min="0" placeholder="Inherit" defaultValue={siteSettings.settings.ownerApprovalThreshold as number | undefined} /></label></div>
        <div className="owner-settings-grid">{toggles.map(([key, label, hint]) => <label className="owner-settings-field" key={key}>{label}<small>{hint}</small><select name={key} defaultValue={String(siteSettings.settings[key] ?? 'inherit')}><option value="inherit">Inherit organization default</option><option value="true">On</option><option value="false">Off</option></select></label>)}</div>
        <details className="owner-settings-advanced"><summary>Advanced labels</summary><label className="owner-settings-field">Custom labels (JSON)<input name="customLabels" defaultValue={siteSettings.settings.customLabels ? JSON.stringify(siteSettings.settings.customLabels) : ''} placeholder="Inherit" /></label></details>
        <div className="owner-settings-actions"><span>Effective accept timeout: {siteSettings.effective.acceptTimeoutSeconds} seconds</span><button className="owner-button owner-button--yellow" disabled={busy}>Save factory overrides</button></div>
      </form>}
    </div>
  </section>;
}
