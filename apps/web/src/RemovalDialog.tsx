import React from 'react';

export type RemovalTarget = { kind: 'asset' | 'site' | 'user'; id: string; name: string };

export function RemovalDialog({ target, busy, onClose, onConfirm }: { target: RemovalTarget; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  const label = target.kind === 'site' ? 'factory' : target.kind === 'user' ? 'user' : 'asset';
  return <div className="owner-removal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="owner-removal-dialog" role="dialog" aria-modal="true" aria-labelledby="owner-removal-title">
      <div className="owner-removal-icon" aria-hidden="true">!</div>
      <h2 id="owner-removal-title">Remove this {label}?</h2>
      <p>Do you want to remove <strong>{target.name}</strong>?</p>
      {target.kind === 'user' && <p>Their access will stop. Ticket history will remain available.</p>}
      {target.kind === 'site' && <p>A factory can only be removed when it has no assets or ticket history.</p>}
      {target.kind === 'asset' && <p>An asset can only be removed when it has no ticket history.</p>}
      <div className="owner-removal-actions"><button type="button" onClick={onClose} disabled={busy}>Cancel</button><button type="button" onClick={onConfirm} disabled={busy}>{busy ? 'Removing…' : 'Yes, remove'}</button></div>
    </section>
  </div>;
}
