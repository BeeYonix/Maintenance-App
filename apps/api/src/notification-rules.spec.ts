import { isQuietHours, shouldSendPush, socketRooms } from './notification-rules';
import type { Principal } from './guards';

describe('notification rules', () => {
  it('handles quiet hours that cross midnight in the configured timezone', () => {
    expect(isQuietHours(new Date('2026-01-01T19:30:00Z'), '23:00', '06:00', 'Asia/Kolkata')).toBe(true);
    expect(isQuietHours(new Date('2026-01-01T05:00:00Z'), '23:00', '06:00', 'Asia/Kolkata')).toBe(false);
  });

  it('does not suppress a critical event during quiet hours by design at the caller', () => {
    const preference = { pushEvents: {}, quietHoursStart: '23:00', quietHoursEnd: '06:00', timeZone: 'Asia/Kolkata' };
    expect(shouldSendPush(preference, 'ticket.escalated', 'CRITICAL', new Date('2026-01-01T20:00:00Z'))).toBe(true);
    expect(shouldSendPush(preference, 'ticket.eta_overrun', 'HIGH', new Date('2026-01-01T20:00:00Z'))).toBe(false);
    expect(shouldSendPush({ ...preference, pushEvents: { 'ticket.escalated': false } }, 'ticket.escalated', 'CRITICAL', new Date('2026-01-01T20:00:00Z'))).toBe(false);
  });

  it('namespaces sockets by organization and assigned site', () => {
    const user = { orgId: 'org-a', membershipId: 'm-1', role: 'TECHNICIAN', siteIds: ['site-a'], allSites: false } as Principal;
    expect(socketRooms(user)).toContain('org:org-a:site:site-a:techs');
    expect(socketRooms(user)).toContain('org:org-a:site:site-a:members');
    expect(socketRooms(user)).not.toContain('org:org-b:site:site-a:techs');
    expect(socketRooms(user)).not.toContain('org:org-a:site:site-b:members');
  });

  it('keeps a site manager out of unassigned site rooms', () => {
    const manager = { orgId: 'org-a', membershipId: 'm-2', role: 'SITE_MANAGER', siteIds: ['site-a'], allSites: false } as Principal;
    expect(socketRooms(manager)).toContain('org:org-a:site:site-a:managers');
    expect(socketRooms(manager)).not.toContain('org:org-a:managers');
    expect(socketRooms(manager)).not.toContain('org:org-a:site:site-b:members');
  });
});
