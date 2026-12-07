import { useQuery, type QueryClient } from '@tanstack/react-query';
import React from 'react';
import { apiRequest, dashboardPath, type DashboardMachine, type DashboardSummary, type PlatformSocket, type SiteSummary } from '@maintenance/api-client';

export type NotificationPage = { items: { id: string; title: string; body: string; event: string; priority: string; ticketId: string | null; siteId: string | null; createdAt: string; acknowledgedAt: string | null; acknowledgedBy?: { user: { name: string | null; email: string } } | null; claimedAt: string | null; claimedBy?: { user: { name: string | null; email: string } } | null }[]; nextCursor: string | null };

function auth(token: string): RequestInit { return { headers: { authorization: `Bearer ${token}` } }; }

export function useDashboardSummary(baseUrl: string, token: string, siteId?: string) {
  return useQuery({ queryKey: ['dashboard', 'summary', siteId], queryFn: () => apiRequest<DashboardSummary>(dashboardPath('/dashboard/summary', siteId), auth(token), baseUrl), refetchInterval: 30_000 });
}

export function useSiteSummaries(baseUrl: string, token: string) {
  return useQuery({ queryKey: ['dashboard', 'sites'], queryFn: () => apiRequest<SiteSummary[]>('/dashboard/by-site', auth(token), baseUrl), refetchInterval: 60_000 });
}

export function useBrokenMachines(baseUrl: string, token: string, siteId?: string) {
  return useQuery({ queryKey: ['dashboard', 'machines', 'BROKEN', siteId], queryFn: () => apiRequest<{ items: DashboardMachine[]; serverTime: string }>(dashboardPath('/dashboard/machines', siteId, 'BROKEN'), auth(token), baseUrl), refetchInterval: 15_000 });
}

export function useMaintenanceMachines(baseUrl: string, token: string, siteId?: string) {
  return useQuery({ queryKey: ['dashboard', 'machines', 'UNDER_MAINTENANCE', siteId], queryFn: () => apiRequest<{ items: DashboardMachine[]; serverTime: string }>(dashboardPath('/dashboard/machines', siteId, 'UNDER_MAINTENANCE'), auth(token), baseUrl), refetchInterval: 15_000 });
}

export function useAlertsFeed(baseUrl: string, token: string) {
  return useQuery({ queryKey: ['dashboard', 'alerts'], queryFn: () => apiRequest<NotificationPage>('/notifications?limit=50', auth(token), baseUrl), refetchInterval: 30_000 });
}

export function useDashboardSocket(socket: PlatformSocket | null, client: QueryClient) {
  React.useEffect(() => {
    if (!socket) return;
    const refresh = (event: string) => {
      if (event.startsWith('ticket.') || event === 'machine.status_changed' || event.startsWith('alert.')) {
        void client.invalidateQueries({ queryKey: ['dashboard'] });
      }
    };
    socket.onAny(refresh);
    return () => { socket.offAny(refresh); };
  }, [client, socket]);
}

export function countdownMilliseconds(target: string, serverOffsetMs: number, localNow = Date.now()) {
  return Math.max(0, Date.parse(target) - (localNow + serverOffsetMs));
}

export function roleTabsFor(role: string) {
  if (role === 'SUPERVISOR') return ['My tickets', 'Raise ticket', 'More'];
  if (role === 'TECHNICIAN') return ['Incoming', 'Active tickets', 'More'];
  if (role === 'OWNER') return ['Dashboard', 'Alerts', 'Tickets', 'Approvals', 'More'];
  return ['Dashboard', 'Alerts', 'Tickets', 'More'];
}

export function ticketNotificationRoute(role: string, ticketId: string) {
  const tab = role === 'SUPERVISOR' ? 'My tickets' : role === 'TECHNICIAN' ? 'Active tickets' : 'Tickets';
  return { tab, url: `maintenance://?ticketId=${encodeURIComponent(ticketId)}` };
}

export function acceptanceCountdown(deadline: string, serverTime: string, localNow = Date.now()) {
  return countdownMilliseconds(deadline, Date.parse(serverTime) - localNow, localNow);
}

export function useCountdown(target: string | null | undefined, serverTime: string | undefined) {
  const [localNow, setLocalNow] = React.useState(Date.now());
  const [serverOffset, setServerOffset] = React.useState(() => serverTime ? Date.parse(serverTime) - Date.now() : 0);
  React.useEffect(() => {
    const timer = setInterval(() => setLocalNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  React.useEffect(() => { if (serverTime) setServerOffset(Date.parse(serverTime) - Date.now()); }, [serverTime]);
  if (!target || !serverTime) return null;
  return countdownMilliseconds(target, serverOffset, localNow);
}
