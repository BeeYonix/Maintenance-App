import React from 'react';

type Site = { id: string; name: string; code: string };
type Role = 'SITE_MANAGER' | 'SUPERVISOR' | 'TECHNICIAN';

export function InviteUserPanel({ sites, factoryHead, busy, onClose, onSend }: { sites: Site[]; factoryHead: boolean; busy: boolean; onClose: () => void; onSend: (input: { name: string; email: string; password: string; role: Role; siteIds: string[] }) => Promise<void> }) {
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmation, setConfirmation] = React.useState('');
  const [role, setRole] = React.useState<Role>('TECHNICIAN');
  const [siteId, setSiteId] = React.useState(factoryHead ? sites[0]?.id ?? '' : '');
  const [error, setError] = React.useState('');
  const [created, setCreated] = React.useState(false);
  const currentSite = siteId || (factoryHead ? sites[0]?.id : undefined);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError('');
    if (!currentSite) { setError('Choose a unit.'); return; }
    if (password.length < 12) { setError('Password must have at least 12 characters.'); return; }
    if (password !== confirmation) { setError('The passwords do not match.'); return; }
    try { await onSend({ name: name.trim(), email: email.trim().toLowerCase(), password, role, siteIds: [currentSite] }); setPassword(''); setConfirmation(''); setCreated(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add user'); }
  }

  return <div className="team-invite-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="team-invite-panel" role="dialog" aria-modal="true" aria-label="Add a team member"><div className="team-invite-top"><span className="team-invite-icon">+</span><button aria-label="Close" onClick={onClose}>×</button></div>{created ? <><span className="team-invite-kicker">ACCOUNT READY</span><h2>User added</h2><p>Share the email and password you chose with the user privately. They can sign in to the Android app now.</p><div className="team-invite-summary"><span>{email}</span><strong>{role === 'SITE_MANAGER' ? 'Unit head' : role.toLowerCase()} · {sites.find((site) => site.id === currentSite)?.name}</strong></div><button className="team-invite-submit" onClick={onClose}>Done</button></> : <><span className="team-invite-kicker">BUILD YOUR TEAM</span><h2>Add a team member</h2><p>Create the app credentials for this user. No invitation message is sent.</p><form onSubmit={(event) => void submit(event)}><label>Name<input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={100} required /></label><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" required /></label><label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} maxLength={128} autoComplete="new-password" required /></label><label>Confirm password<input type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" required /></label><label>Role<select value={role} onChange={(event) => setRole(event.target.value as Role)}>{!factoryHead && <option value="SITE_MANAGER">Unit head</option>}<option value="SUPERVISOR">Supervisor</option><option value="TECHNICIAN">Technician</option></select></label><label>Unit{factoryHead ? <div className="team-invite-readonly">{sites[0]?.name ?? 'No assigned unit'}</div> : <select value={siteId} onChange={(event) => setSiteId(event.target.value)} required><option value="">Select a unit</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>}</label>{error && <p className="team-invite-error" role="alert">{error}</p>}<button className="team-invite-submit" disabled={busy || !currentSite}>{busy ? 'Creating…' : 'Create account'}</button></form></>}</section></div>;
}
