import type { Principal } from './guards';

type PushPreference = { pushEvents?: Record<string, boolean>; quietHoursStart: string | null; quietHoursEnd: string | null; timeZone: string };

export function isQuietHours(now: Date, start: string | null, end: string | null, timeZone: string): boolean {
  if (!start || !end) return false;
  let current: number;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    current = Number(parts.find((part) => part.type === 'hour')?.value) * 60 + Number(parts.find((part) => part.type === 'minute')?.value);
  } catch { return false; }
  const toMinutes = (value: string) => {
    const [hour, minute] = value.split(':').map(Number);
    return (hour ?? 0) * 60 + (minute ?? 0);
  };
  const from = toMinutes(start);
  const until = toMinutes(end);
  if (from === until) return false;
  return from < until ? current >= from && current < until : current >= from || current < until;
}

export function socketRooms(user: Principal): string[] {
  const rooms = [`org:${user.orgId}:member:${user.membershipId}`];
  if (user.role === 'OWNER') rooms.push(`org:${user.orgId}:owner`);
  for (const siteId of user.siteIds) {
    rooms.push(`org:${user.orgId}:site:${siteId}:members`);
    if (user.role === 'TECHNICIAN') rooms.push(`org:${user.orgId}:site:${siteId}:techs`);
    if (user.role === 'SUPERVISOR') rooms.push(`org:${user.orgId}:site:${siteId}:supervisors`);
    if (user.role === 'SITE_MANAGER' || user.role === 'ADMIN') rooms.push(`org:${user.orgId}:site:${siteId}:managers`);
  }
  return rooms;
}

export function shouldSendPush(preference: PushPreference | null, event: string, priority: string, now: Date): boolean {
  if (preference?.pushEvents?.[event] === false) return false;
  return priority === 'CRITICAL' || !preference || !isQuietHours(now, preference.quietHoursStart, preference.quietHoursEnd, preference.timeZone);
}
