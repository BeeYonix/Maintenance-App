import { downtimeMinutesInMonth, downtimeMonths } from './monthly-downtime';

describe('monthly downtime in India time', () => {
  it('rolls to a new month at midnight on the first and retains two prior months', () => {
    const before = downtimeMonths(new Date('2026-12-31T18:29:59Z'));
    const after = downtimeMonths(new Date('2026-12-31T18:30:00Z'));
    expect(before.map((month) => month.key)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(after.map((month) => month.key)).toEqual(['2027-01', '2026-12', '2026-11']);
    expect(after[0]?.label).toBe('January');
  });

  it('splits an active breakdown at the month boundary', () => {
    const now = new Date('2027-01-01T18:30:00Z');
    const [january, december] = downtimeMonths(now);
    const broken = new Date('2026-12-31T18:00:00Z');
    expect(downtimeMinutesInMonth(broken, null, december!, now)).toBe(30);
    expect(downtimeMinutesInMonth(broken, null, january!, now)).toBe(1440);
  });

  it('stops downtime at technician resolution', () => {
    const now = new Date('2027-01-02T00:00:00Z');
    const [january] = downtimeMonths(now);
    expect(downtimeMinutesInMonth(new Date('2027-01-01T00:00:00Z'), new Date('2027-01-01T00:45:00Z'), january!, now)).toBe(45);
  });
});
