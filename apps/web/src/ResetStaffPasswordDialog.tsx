import React from 'react';

export function ResetStaffPasswordDialog({ name, busy, onClose, onSave }: { name: string; busy: boolean; onClose: () => void; onSave: (password: string) => Promise<void> }) {
  const [password, setPassword] = React.useState('');
  const [confirmation, setConfirmation] = React.useState('');
  const [error, setError] = React.useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError('');
    if (password.length < 12) { setError('Use at least 12 characters.'); return; }
    if (password !== confirmation) { setError('The passwords do not match.'); return; }
    try { await onSave(password); setPassword(''); setConfirmation(''); onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not reset password'); }
  }

  return <div className="team-invite-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="team-invite-panel" role="dialog" aria-modal="true" aria-label={`Reset password for ${name}`}><div className="team-invite-top"><span className="team-invite-icon">↻</span><button type="button" aria-label="Close" onClick={onClose}>×</button></div><span className="team-invite-kicker">USER ACCESS</span><h2>Reset password</h2><p>Set a new password for {name}. Give it to them privately; their existing sessions will be signed out.</p><form onSubmit={(event) => void submit(event)}><label>New password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required /></label><label>Confirm new password<input type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required /></label>{error && <p className="team-invite-error" role="alert">{error}</p>}<button className="team-invite-submit" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button></form></section></div>;
}
