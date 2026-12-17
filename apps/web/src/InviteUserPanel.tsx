import React from 'react';

type Site = { id: string; name: string; code: string };
type Role = 'SITE_MANAGER' | 'SUPERVISOR' | 'TECHNICIAN';

export function InviteUserPanel({ sites, factoryHead, busy, onClose, onSend }: { sites: Site[]; factoryHead: boolean; busy: boolean; onClose: () => void; onSend: (input: { phone: string; role: Role; siteIds: string[] }) => Promise<void> }) {
  const [phone, setPhone] = React.useState('+91');
  const [role, setRole] = React.useState<Role>('TECHNICIAN');
  const [siteId, setSiteId] = React.useState(factoryHead ? sites[0]?.id ?? '' : '');
  const [error, setError] = React.useState('');
  const [sent, setSent] = React.useState(false);
  const currentSite = siteId || (factoryHead ? sites[0]?.id : undefined);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError('');
    if (!/^\+[1-9]\d{6,14}$/.test(phone.replace(/[\s().-]/g, ''))) { setError('Enter the WhatsApp number with country code, for example +919876543210.'); return; }
    if (!currentSite) { setError('Choose a factory.'); return; }
    try { await onSend({ phone: phone.replace(/[\s().-]/g, ''), role, siteIds: [currentSite] }); setSent(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not send invitation'); }
  }

  return <div className="team-invite-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="team-invite-panel" role="dialog" aria-modal="true" aria-label="Invite a team member"><div className="team-invite-top"><span className="team-invite-icon">✉</span><button aria-label="Close" onClick={onClose}>×</button></div>{sent ? <><span className="team-invite-kicker">INVITATION REQUESTED</span><h2>Invite sent to WhatsApp</h2><p>The recipient can verify the invited number and open the Android app. Delivery and setup status appear in Invitations.</p><div className="team-invite-summary"><span>{phone}</span><strong>{role === 'SITE_MANAGER' ? 'Factory head' : role.toLowerCase()} · {sites.find((site) => site.id === currentSite)?.name}</strong></div><button className="team-invite-submit" onClick={onClose}>Done</button></> : <><span className="team-invite-kicker">BUILD YOUR TEAM</span><h2>Invite a team member</h2><p>We'll send the setup and app download links from your company's WhatsApp number.</p><form onSubmit={(event) => void submit(event)}><label>WhatsApp number<input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" required /></label><label>Role<select value={role} onChange={(event) => setRole(event.target.value as Role)}>{!factoryHead && <option value="SITE_MANAGER">Factory head</option>}<option value="SUPERVISOR">Supervisor</option><option value="TECHNICIAN">Technician</option></select></label><label>Factory{factoryHead ? <div className="team-invite-readonly">{sites[0]?.name ?? 'No assigned factory'}</div> : <select value={siteId} onChange={(event) => setSiteId(event.target.value)} required><option value="">Select a factory</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>}</label>{error && <p className="team-invite-error" role="alert">{error}</p>}<button className="team-invite-submit" disabled={busy || !currentSite}>{busy ? 'Sending…' : 'Send WhatsApp invite'}</button></form></>}</section></div>;
}
