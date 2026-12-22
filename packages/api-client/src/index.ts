import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';

export type ApiError = { code: string; message: string; details?: unknown };

export type DashboardSummary = { running: number; broken: number; underMaintenance: number; openTickets: number; serverTime: string };
export type SiteSummary = { id: string; name: string; code: string; running: number; broken: number; underMaintenance: number; openTickets: number };
export type DashboardMachine = {
  id: string; name: string; machineCode: string | null; description: string | null; status: 'RUNNING' | 'BROKEN' | 'UNDER_MAINTENANCE'; site: { id: string; name: string; code: string };
  activeTicket: null | { id: string; ticketNo: string; description: string; status: string; brokenSince: string; isEscalated: boolean; etaAt: string | null; diagnosis: string | null; targetTechnicians?: { id: string; name: string }[]; raisedBy: { user: { name: string | null; email: string; phone: string | null } }; assignedTo: { user: { name: string | null; email: string; phone: string | null } } | null; attachments: { id: string; url: string }[]; events: { type: string; createdAt: string; details: unknown }[]; comments: { body: string; createdAt: string; author: { user: { name: string | null; email: string } } }[] };
};

export type CodedMachine = { name: string; machineCode?: string | null };
export function machineLabel(machine: CodedMachine): string {
  return machine.machineCode ? `${machine.machineCode} · ${machine.name}` : machine.name;
}
export function compareMachinesByCode(left: CodedMachine, right: CodedMachine): number {
  const leftCode = left.machineCode ?? '';
  const rightCode = right.machineCode ?? '';
  const leftSerial = leftCode.match(/(\d+)\s*$/);
  const rightSerial = rightCode.match(/(\d+)\s*$/);
  if (leftSerial && rightSerial) {
    const difference = Number(leftSerial[1]) - Number(rightSerial[1]);
    if (difference) return difference;
  } else if (leftSerial || rightSerial) {
    return leftSerial ? -1 : 1;
  }
  return leftCode.localeCompare(rightCode, undefined, { numeric: true }) || left.name.localeCompare(right.name);
}

export type PlatformSocket = Socket<Record<string, (...args: never[]) => void>, Record<string, (...args: never[]) => void>>;

export function connectPlatformSocket(baseUrl: string, token: string): PlatformSocket {
  return io(new URL(baseUrl).origin, { auth: { token }, transports: ['websocket', 'polling'], reconnection: true });
}

export function dashboardPath(path: string, siteId?: string, status?: string) {
  const params = new URLSearchParams();
  if (siteId) params.set('siteId', siteId);
  if (status) params.set('status', status);
  const query = params.toString();
  return `${path}${query ? `?${query}` : ''}`;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}, baseUrl = ''): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(typeof FormData !== 'undefined' && init.body instanceof FormData) && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const normalizedUrl = `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
  const response = await fetch(normalizedUrl, {
    ...init,
    headers,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ code: 'HTTP_ERROR', message: response.statusText })) as ApiError;
    throw Object.assign(new Error(error.message), { code: error.code, status: response.status });
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}
