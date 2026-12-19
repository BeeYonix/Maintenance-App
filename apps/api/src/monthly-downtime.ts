export type DowntimeMonth = { key: string; label: string; start: Date; end: Date };

const indiaOffsetMs = 330 * 60_000;

export function downtimeMonths(now: Date): DowntimeMonth[] {
  const local = new Date(now.getTime() + indiaOffsetMs);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  return [0, 1, 2].map((offset) => {
    const start = new Date(Date.UTC(year, month - offset, 1) - indiaOffsetMs);
    const end = new Date(Date.UTC(year, month - offset + 1, 1) - indiaOffsetMs);
    const keyDate = new Date(Date.UTC(year, month - offset, 1));
    return { key: `${keyDate.getUTCFullYear()}-${String(keyDate.getUTCMonth() + 1).padStart(2, '0')}`, label: new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' }).format(keyDate), start, end };
  });
}

export function downtimeMinutesInMonth(brokenSince: Date, resolvedAt: Date | null, month: DowntimeMonth, now: Date) {
  const start = Math.max(brokenSince.getTime(), month.start.getTime());
  const end = Math.min(resolvedAt?.getTime() ?? now.getTime(), month.end.getTime(), now.getTime());
  return Math.max(0, (end - start) / 60_000);
}
