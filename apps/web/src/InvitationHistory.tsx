import React from 'react';

export type TeamInvitation = { id: string; email: string; phone: string | null; role: string; siteIds: string[]; expiresAt: string; acceptedAt: string | null };
type Site = { id: string; name: string };

export function InvitationHistory({ invitations, sites, busy, onResend }: { invitations: TeamInvitation[]; sites: Site[]; busy: boolean; onResend: (id: string) => Promise<void> }) {
  const phoneInvites = invitations.filter((invite) => invite.phone);
  if (!phoneInvites.length) return null;
  return <section className="team-invite-history"><div><h2>WhatsApp invitations</h2><p>Track who has joined your factory team.</p></div><div className="team-invite-history-list">{phoneInvites.map((invite) => { const status = invite.acceptedAt ? 'Accepted' : Date.parse(invite.expiresAt) < Date.now() ? 'Expired' : 'Pending'; return <article key={invite.id}><div><strong>{invite.phone!.replace(/.(?=.{4})/g, '•')}</strong><span>{invite.role === 'SITE_MANAGER' ? 'Factory head' : invite.role.toLowerCase()} · {invite.siteIds.map((id) => sites.find((site) => site.id === id)?.name).filter(Boolean).join(', ')}</span></div><div className="team-invite-history-side"><b data-status={status}>{status}</b><small>{status === 'Accepted' ? `Joined ${new Date(invite.acceptedAt!).toLocaleDateString()}` : `Expires ${new Date(invite.expiresAt).toLocaleDateString()}`}</small>{status !== 'Accepted' && <button disabled={busy} onClick={() => void onResend(invite.id)}>Resend</button>}</div></article>; })}</div></section>;
}
