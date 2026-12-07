import { describe, expect, it } from 'vitest';
import { acceptanceCountdown, countdownMilliseconds, roleTabsFor, ticketNotificationRoute } from './index';

describe('countdownMilliseconds', () => {
  it('corrects local clock using the server offset', () => {
    expect(countdownMilliseconds('2026-01-01T00:02:00.000Z', 30_000, Date.parse('2026-01-01T00:00:00.000Z'))).toBe(90_000);
  });

  it('never returns a negative countdown', () => {
    expect(countdownMilliseconds('2026-01-01T00:00:00.000Z', 0, Date.parse('2026-01-01T00:01:00.000Z'))).toBe(0);
  });

  it('uses server time to render acceptance deadlines after backgrounding', () => {
    expect(acceptanceCountdown('2026-01-01T00:01:00.000Z', '2026-01-01T00:00:30.000Z', Date.parse('2026-01-01T00:00:00.000Z'))).toBe(30_000);
  });
});

describe('roleTabsFor', () => {
  it('shows ticket work to technicians and supervisors, and monitoring to other roles', () => {
    expect(roleTabsFor('TECHNICIAN')).toEqual(['Incoming', 'Active tickets', 'More']);
    expect(roleTabsFor('SUPERVISOR')).toContain('Raise ticket');
    expect(roleTabsFor('OWNER')).toContain('Alerts');
    expect(roleTabsFor('VIEWER')).toContain('Dashboard');
  });
});

describe('ticket notification routing', () => {
  it('opens the ticket tab for each role and encodes ticket IDs in deep links', () => {
    expect(ticketNotificationRoute('TECHNICIAN', 'ticket/id')).toEqual({ tab: 'Active tickets', url: 'maintenance://?ticketId=ticket%2Fid' });
    expect(ticketNotificationRoute('SUPERVISOR', 'id').tab).toBe('My tickets');
    expect(ticketNotificationRoute('OWNER', 'id').tab).toBe('Tickets');
  });
});
