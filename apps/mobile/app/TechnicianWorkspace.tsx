import React from 'react';
import { machineLabel } from '@maintenance/api-client';
import { API_URL } from '../src/config/api';
import { ActivityIndicator, Alert, AppState, Image, NativeModules, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, Vibration, View, type ImageSourcePropType } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TechnicianSettings } from './TechnicianSettings';
import { BrandLockup } from '../src/components/brand/BrandLockup';
import { TechnicianTicketPopup } from './TechnicianTicketPopup';
import * as Haptics from 'expo-haptics';
import { useAudioPlayer } from 'expo-audio';
import type { PlatformSocket } from '@maintenance/api-client';
import { ScreenTransition } from '../src/motion/ScreenTransition';
import { useNavigationLock } from '../src/motion/useNavigationLock';
import { useAndroidBack } from '../src/motion/useAndroidBack';
import { MotionPressable } from '../src/motion/Pressable';
import { StaggerItem } from '../src/motion/StaggerItem';
import { Skeleton } from '../src/motion/Skeleton';
import type { TransitionPreset } from '../src/motion/transitions';

type Ticket = {
  id: string; ticketNo: string; status: string; description: string; priority?: string; createdAt: string; acceptedAt: string | null; resolvedAt: string | null;
  acceptDeadlineAt: string; etaAt: string | null; etaMinutes?: number | null; diagnosis: string | null;
  site: { id: string; name: string; code: string };
  asset: { name: string; machineCode: string | null };
  raisedBy: { user: { name: string | null; email: string } };
  assignedTo: { id: string; user?: { name: string | null } } | null;
  attachments?: { id: string; url?: string }[];
  events?: { type: string; createdAt: string; details?: { reason?: string; toTechnicianName?: string } }[];
};
type Call = <T,>(path: string, init?: RequestInit) => Promise<T>;
type List = { items: Ticket[]; serverTime: string };
type Section = 'Incoming' | 'Active' | 'Done';

const c = { bg: '#111827', panel: '#202b3d', panel2: '#364153', white: '#f7f9ff', muted: '#9cb4d2', yellow: '#ffc228', green: '#1bc965', blue: '#37c4fa', line: '#364152' };

function clock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
function Button({ label, onPress, color = c.yellow, disabled = false }: { label: string; onPress: () => void; color?: string; disabled?: boolean }) {
  return <MotionPressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button, { backgroundColor: color, opacity: disabled ? 0.5 : 1 }]}><Text style={s.buttonText}>{label}</Text></MotionPressable>;
}
function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[s.chip, selected && { backgroundColor: c.yellow }]}><Text style={[s.chipText, selected && { color: c.bg }]}>{label}</Text></Pressable>;
}

export function TechnicianWorkspace({ call, socket, token, siteId, sites, membershipId, name, logoSource, pushStatus, deepTicketId, onClearDeepTicket, onSignOut }: { call: Call; socket: PlatformSocket; token: string; siteId: string; sites: { id: string; name: string }[]; membershipId: string; name?: string; logoSource?: ImageSourcePropType; pushStatus: string; deepTicketId?: string; onClearDeepTicket: () => void; onSignOut: () => void }) {
  const [tickets, setTickets] = React.useState<Ticket[]>([]);
  const navigationLock = useNavigationLock();
  const [motion, setMotion] = React.useState<{ preset: TransitionPreset; direction: 'forward' | 'back' }>({ preset: 'none', direction: 'forward' });
  const [unacceptedTickets, setUnacceptedTickets] = React.useState<Ticket[]>([]);
  const [section, setSection] = React.useState<Section>('Incoming');
  const [selected, setSelected] = React.useState<Ticket | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState('');
  const [now, setNow] = React.useState(Date.now());
  const [offset, setOffset] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [alertQueue, setAlertQueue] = React.useState<Ticket[]>([]);
  const [alertBusy, setAlertBusy] = React.useState(false);
  const [alertClosing, setAlertClosing] = React.useState(false);
  const [alertError, setAlertError] = React.useState('');
  const [foreground, setForeground] = React.useState(AppState.currentState === 'active');
  const [nativeSoundStarted, setNativeSoundStarted] = React.useState(false);
  const alertSound = useAudioPlayer(require('../assets/ticket-alert.wav'));
  const seenAlerts = React.useRef(new Set<string>());
  const acceptingAlert = React.useRef(false);

  const load = React.useCallback(async () => {
    try {
      const result = await call<List>('/tickets?limit=100');
      setOffset(Date.parse(result.serverTime) - Date.now());
      const visible = result.items.filter((ticket) => !siteId || ticket.site.id === siteId);
      setTickets(visible);
      const raised = result.items.filter((ticket) => ticket.status === 'RAISED');
      setUnacceptedTickets(raised);
      const fresh = raised.filter((ticket) => !seenAlerts.current.has(`${ticket.id}:${ticket.acceptDeadlineAt}`));
      fresh.forEach((ticket) => seenAlerts.current.add(`${ticket.id}:${ticket.acceptDeadlineAt}`));
      const priority = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 } as Record<string, number>;
      setAlertQueue((current) => [...current.filter((ticket) => raised.some((item) => item.id === ticket.id)), ...fresh].sort((a, b) => (priority[b.priority ?? 'MEDIUM'] ?? 2) - (priority[a.priority ?? 'MEDIUM'] ?? 2)));
      setError('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load tickets'); }
    finally { setLoading(false); setRefreshing(false); }
  }, [call, siteId]);
  React.useEffect(() => { void load(); const timer = setInterval(() => void load(), 5_000); return () => clearInterval(timer); }, [load]);
  React.useEffect(() => { const onTicket = (event: string) => { if (event === 'ticket.created' || event === 'ticket.reopened' || event === 'ticket.transferred' || event === 'ticket.accepted') void load(); }; socket.onAny(onTicket); return () => { socket.offAny(onTicket); }; }, [socket, load]);
  React.useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  React.useEffect(() => { const subscription = AppState.addEventListener('change', (state) => setForeground(state === 'active')); return () => subscription.remove(); }, []);
  React.useEffect(() => { if (deepTicketId) void call<Ticket>(`/tickets/${deepTicketId}`).then(setSelected).catch(() => undefined); }, [deepTicketId, call]);

  const incoming = tickets.filter((ticket) => ticket.status === 'RAISED');
  const ringingTicket = unacceptedTickets[0];
  const nativeAlert = NativeModules.TicketAlertNative as { startTicket?: (id: string, deadline: number, title: string, body: string) => Promise<boolean>; stopTicket: (id: string) => void; stopAll: () => void } | undefined;
  const lastRingingId = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!ringingTicket) {
      if (lastRingingId.current) nativeAlert?.stopTicket(lastRingingId.current);
      lastRingingId.current = null;
      setNativeSoundStarted(false);
      return;
    }
    lastRingingId.current = ringingTicket.id;
    if (!foreground || !nativeAlert?.startTicket) { setNativeSoundStarted(false); return; }
    let live = true;
    setNativeSoundStarted(false);
    void nativeAlert.startTicket(ringingTicket.id, Date.parse(ringingTicket.acceptDeadlineAt), `New ticket: ${machineLabel(ringingTicket.asset)}`, 'Tap to accept this maintenance ticket')
      .then(() => { if (live) setNativeSoundStarted(true); })
      .catch(() => { if (live) setNativeSoundStarted(false); });
    return () => { live = false; };
  }, [ringingTicket?.id, ringingTicket?.acceptDeadlineAt, foreground]);
  const shouldSound = foreground && !!ringingTicket && !nativeSoundStarted;
  React.useEffect(() => {
    if (!shouldSound) { alertSound.pause(); Vibration.cancel(); return; }
    let cancelled = false;
    alertSound.loop = true;
    if (Platform.OS === 'android') Vibration.vibrate([0, 450, 250, 450, 900], true);
    void alertSound.seekTo(0).catch(() => undefined).then(() => { if (!cancelled) alertSound.play(); }).catch((cause) => console.warn('Ticket alert sound failed', cause));
    return () => { cancelled = true; alertSound.pause(); Vibration.cancel(); };
  }, [ringingTicket?.id, shouldSound, alertSound]);
  const active = tickets.filter((ticket) => ticket.assignedTo?.id === membershipId && ['ACCEPTED', 'REPAIR_IN_PROGRESS'].includes(ticket.status));
  const done = tickets.filter((ticket) => ticket.assignedTo?.id === membershipId && ['RESOLVED_BY_TECH', 'CLOSED'].includes(ticket.status));
  const fixedThisWeek = done.filter((ticket) => ticket.resolvedAt && Date.parse(ticket.resolvedAt) >= now - 7 * 24 * 60 * 60_000).length;
  const accepted = tickets.filter((ticket) => ticket.assignedTo?.id === membershipId && ticket.acceptedAt);
  const averageAcceptSeconds = accepted.length ? Math.round(accepted.reduce((sum, ticket) => {
    const lastOffer = [...(ticket.events ?? [])].reverse().find((event) => event.type === 'TICKET_TRANSFERRED' || event.type === 'TICKET_REOPENED' || event.type === 'TICKET_RAISED');
    return sum + Math.max(0, (Date.parse(ticket.acceptedAt!) - Date.parse(lastOffer?.createdAt ?? ticket.createdAt)) / 1000);
  }, 0) / accepted.length) : 0;
  const displayName = name || tickets.find((ticket) => ticket.assignedTo?.id === membershipId)?.assignedTo?.user?.name || 'Technician';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const rows = section === 'Incoming' ? incoming : section === 'Active' ? active : done;
  const open = async (ticket: Ticket) => {
    navigationLock(() => { setMotion({ preset: 'forwardSlide', direction: 'forward' }); setSelected(ticket); });
    try { setSelected(await call<Ticket>(`/tickets/${ticket.id}`)); }
    catch (cause) { Alert.alert('Could not open ticket', cause instanceof Error ? cause.message : 'Request failed'); }
  };
  const close = () => navigationLock(() => { setMotion({ preset: 'forwardSlide', direction: 'back' }); setSelected(null); onClearDeepTicket(); });
  useAndroidBack(settingsOpen || !!selected, () => { if (settingsOpen) { setMotion({ preset: 'forwardSlide', direction: 'back' }); setSettingsOpen(false); } else close(); });
  const dismissAlert = () => { setAlertQueue((current) => current.slice(1)); setAlertError(''); };
  const alertTicket = alertQueue[0] ?? null;
  const acceptAlert = async () => {
    if (!alertTicket || acceptingAlert.current) return;
    acceptingAlert.current = true;
    setAlertBusy(true); setAlertError('');
    try {
      const updated = await call<Ticket>(`/tickets/${alertTicket.id}/accept`, { method: 'POST' });
      (NativeModules.TicketAlertNative as { stopTicket?: (id: string) => void } | undefined)?.stopTicket?.(updated.id);
      setUnacceptedTickets((current) => current.filter((ticket) => ticket.id !== updated.id));
      setTickets((current) => current.map((ticket) => ticket.id === updated.id ? updated : ticket));
      setAlertClosing(true);
      setTimeout(() => { dismissAlert(); setAlertClosing(false); setMotion({ preset: 'forwardSlide', direction: 'forward' }); setSelected(updated); setSection('Active'); setSettingsOpen(false); }, 150);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      void load();
    } catch (cause) {
      if ((cause as { status?: number }).status === 409) { dismissAlert(); Alert.alert('Ticket already taken'); void load(); }
      else setAlertError(cause instanceof Error ? cause.message : 'Could not accept ticket');
    } finally { acceptingAlert.current = false; setAlertBusy(false); }
  };
  const perform = async (path: string, body?: object, method: 'POST' | 'PATCH' = 'POST') => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const updated = await call<Ticket>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (updated.status !== 'RAISED') setUnacceptedTickets((current) => current.filter((ticket) => ticket.id !== updated.id));
      setTickets((current) => current.map((ticket) => ticket.id === updated.id ? updated : ticket));
      if (updated.status === 'REPAIR_IN_PROGRESS') setMotion({ preset: 'forwardSlide', direction: 'forward' });
      setSelected(updated);
      await load();
      if (updated.status === 'CLOSED' || updated.status === 'RESOLVED_BY_TECH') { setMotion({ preset: 'fadeThrough', direction: 'back' }); setSection('Done'); setSelected(null); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); Alert.alert('Repair completed', 'The supervisor has been notified.'); }
    } catch (cause) { Alert.alert('Could not update ticket', cause instanceof Error ? cause.message : 'Request failed'); }
    finally { setBusy(false); }
  };

  const transfer = async (technicianId: string, reason: string) => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await call(`/tickets/${selected.id}/transfer`, { method: 'POST', body: JSON.stringify({ technicianId, reason }) });
      setSelected(null); setSection('Active');
      await load();
      Alert.alert('Ticket transferred', 'The new technician has been alerted. Machine downtime continues from the original breakdown.');
    } catch (cause) { Alert.alert('Could not transfer ticket', cause instanceof Error ? cause.message : 'Request failed'); }
    finally { setBusy(false); }
  };

  return <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
    <View style={s.topBar}><BrandLockup compact /><View style={s.topBarBottom}><Pressable style={{ flex: 1, minWidth: 0 }} onPress={() => settingsOpen ? setSettingsOpen(false) : selected ? close() : setSection('Incoming')}><Text numberOfLines={1} style={s.topTitle}>{settingsOpen ? 'Settings' : selected ? selected.status === 'RAISED' ? 'Incoming ticket' : selected.status === 'ACCEPTED' ? 'Diagnosis and ETA' : 'Repair in progress' : 'My tickets'}</Text></Pressable><Pressable accessibilityRole="button" onPress={() => { setMotion({ preset: 'forwardSlide', direction: settingsOpen ? 'back' : 'forward' }); setSettingsOpen((open) => !open); }}><Text style={s.topAction}>{settingsOpen ? 'Back' : 'More  ⋯'}</Text></Pressable></View></View>
    <ScreenTransition key={settingsOpen ? 'settings' : selected ? `${selected.id}:${selected.status}` : `list:${section}`} preset={motion.preset} direction={motion.direction}>{settingsOpen ? <TechnicianSettings call={call} sites={sites} pushStatus={pushStatus} onSignOut={onSignOut} /> : selected ? <TicketView ticket={selected} token={token} now={now + offset} busy={busy} call={call} membershipId={membershipId} onTransfer={(technicianId, reason) => void transfer(technicianId, reason)} onBack={close} onAccept={() => void perform(`/tickets/${selected.id}/accept`)} onDiagnose={(diagnosis, etaMinutes) => void perform(`/tickets/${selected.id}/diagnosis`, { diagnosis, etaMinutes })} onRevise={(etaMinutes, reason) => void perform(`/tickets/${selected.id}/eta`, { etaMinutes, reason }, 'PATCH')} onResolve={(resolution) => void perform(`/tickets/${selected.id}/resolve`, { resolution })} /> : <ScrollView style={s.scroll} refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.yellow} onRefresh={() => { setRefreshing(true); void load(); }} />}>
      <Text style={s.greeting}>{greeting}, {displayName}</Text>
      <View style={s.tabs}>{(['Incoming', 'Active', 'Done'] as const).map((item) => <Pressable key={item} onPress={() => { setMotion({ preset: 'crossFade', direction: 'forward' }); setSection(item); void Haptics.selectionAsync().catch(() => undefined); }} style={[s.tab, section === item && s.tabSelected]}><Text style={[s.tabText, section === item && s.tabTextSelected]}>{item}{item === 'Incoming' ? ` ${incoming.length}` : item === 'Active' ? ` ${active.length}` : ''}</Text></Pressable>)}</View>
      <Text style={s.hint}>{section === 'Incoming' ? 'Incoming: accept before the timer ends' : section === 'Active' ? 'Your accepted tickets and active repairs' : 'Repairs completed by you'}</Text>
      {error ? <Text style={s.error}>{error}</Text> : null}
      {loading ? <Skeleton rows={3} /> : rows.length === 0 ? <Text style={s.empty}>No {section.toLowerCase()} tickets right now.</Text> : rows.map((ticket, index) => <StaggerItem index={index} key={ticket.id}><MotionPressable accessibilityRole="button" onPress={() => void open(ticket)} style={s.ticketRow}><View style={{ flex: 1 }}><Text style={s.ticketName}>{machineLabel(ticket.asset)}</Text><Text style={s.ticketMeta}>{ticket.site.name} · {ticket.ticketNo}</Text></View><View style={[s.badge, { backgroundColor: ticket.status === 'RAISED' ? c.yellow : ticket.status === 'REPAIR_IN_PROGRESS' ? c.blue : c.panel2 }]}><Text style={s.badgeText}>{ticket.status === 'RAISED' ? Date.parse(ticket.acceptDeadlineAt) > now + offset ? `${clock(Date.parse(ticket.acceptDeadlineAt) - now - offset)} left` : 'Overdue' : ticket.status === 'REPAIR_IN_PROGRESS' && ticket.etaAt ? `${clock(Date.parse(ticket.etaAt) - now - offset)} left` : ticket.status === 'ACCEPTED' ? 'Diagnose' : ticket.status === 'RESOLVED_BY_TECH' ? 'Awaiting close' : 'Done'}</Text></View></MotionPressable></StaggerItem>)}
      {section === 'Incoming' && <><Text style={s.sectionTitle}>Active repair</Text>{active.filter((ticket) => ticket.status === 'REPAIR_IN_PROGRESS').slice(0, 1).map((ticket) => <Pressable key={ticket.id} onPress={() => void open(ticket)} style={s.ticketRow}><View style={{ flex: 1, minWidth: 0 }}><Text style={s.ticketName}>{machineLabel(ticket.asset)}</Text><Text style={s.ticketMeta}>{ticket.site.name} · {ticket.ticketNo}</Text></View><Text style={[s.ticketMeta, { color: c.blue, flexShrink: 0 }]}>Open →</Text></Pressable>)}
      <View style={s.metrics}><View style={s.metric}><Text style={s.metricNumber}>{fixedThisWeek}</Text><Text style={s.ticketMeta}>Fixed this week</Text></View><View style={s.metric}><Text style={s.metricNumber}>{averageAcceptSeconds}s</Text><Text style={s.ticketMeta}>Avg. accept time</Text></View></View></>}
    </ScrollView>}</ScreenTransition>
    <TechnicianTicketPopup ticket={alertTicket} token={token} serverNow={now + offset} busy={alertBusy} closing={alertClosing} error={alertError} onAccept={() => void acceptAlert()} onDetails={() => { if (alertTicket) void open(alertTicket); dismissAlert(); setSettingsOpen(false); }} onDismiss={dismissAlert} />
  </SafeAreaView>;
}

function TicketView({ ticket, token, now, busy, call, membershipId, onTransfer, onBack, onAccept, onDiagnose, onRevise, onResolve }: { ticket: Ticket; token: string; now: number; busy: boolean; call: Call; membershipId: string; onTransfer: (technicianId: string, reason: string) => void; onBack: () => void; onAccept: () => void; onDiagnose: (diagnosis: string, etaMinutes: number) => void; onRevise: (etaMinutes: number, reason: string) => void; onResolve: (resolution: string) => void }) {
  const [likelyCauses, setLikelyCauses] = React.useState(['Electrical', 'Mechanical', 'Hydraulic', 'Software', 'Other']);
  const [cause, setCause] = React.useState('Electrical');
  React.useEffect(() => { let active = true; void call<{ causes: string[] }>('/organization/likely-causes').then(({ causes }) => { if (active && causes.length) { setLikelyCauses(causes); setCause((current) => causes.includes(current) ? current : causes[0]!); } }).catch(() => undefined); return () => { active = false; }; }, [call]);
  const [finding, setFinding] = React.useState('');
  const [eta, setEta] = React.useState(30);
  const [customEta, setCustomEta] = React.useState('');
  const [spare, setSpare] = React.useState(false);
  const [revising, setRevising] = React.useState(false);
  const [revisedEta, setRevisedEta] = React.useState('');
  const [etaReason, setEtaReason] = React.useState('');
  const [resolution, setResolution] = React.useState('');
  const [transferring, setTransferring] = React.useState(false);
  const [technicians, setTechnicians] = React.useState<{ id: string; user: { name: string | null; email: string } }[]>([]);
  const [transferTo, setTransferTo] = React.useState('');
  const [transferReason, setTransferReason] = React.useState('');
  React.useEffect(() => { if (!transferring) return; void call<typeof technicians>(`/users/technicians?siteId=${encodeURIComponent(ticket.site.id)}`).then((items) => setTechnicians(items.filter((item) => item.id !== membershipId))).catch(() => Alert.alert('Could not load technicians')); }, [transferring, call, ticket.site.id, membershipId]);
  const remaining = ticket.status === 'RAISED' ? Date.parse(ticket.acceptDeadlineAt) - now : ticket.etaAt ? Date.parse(ticket.etaAt) - now : 0;
  const progress = ticket.etaMinutes ? Math.max(0, Math.min(100, 100 - remaining / (ticket.etaMinutes * 60_000) * 100)) : 0;
  const minutes = eta === 0 ? Number(customEta) : eta;
  const photo = ticket.attachments?.find((item) => item.id);
  return <View style={s.detail}>
    <ScrollView contentContainerStyle={{ paddingBottom: 22 }}>
      <Pressable onPress={onBack}><Text style={s.back}>‹  My tickets</Text></Pressable>
      {ticket.status === 'RAISED' ? <>
        <View style={s.ticketHeading}><Text style={s.hint}>New ticket {ticket.ticketNo}</Text><Text style={[s.badgeText, s.priority]}>{ticket.priority || 'HIGH'}</Text></View>
        <View style={s.countCircle}><Text numberOfLines={1} adjustsFontSizeToFit style={s.countNumber}>{clock(remaining)}</Text><Text style={s.ticketMeta}>to accept</Text></View>
        <Text style={s.machineTitle}>{machineLabel(ticket.asset)}</Text><Text style={s.ticketMeta}>{ticket.site.name} · raised by {ticket.raisedBy.user.name || ticket.raisedBy.user.email}</Text>
        {photo ? <Image source={{ uri: `${API_URL}/tickets/${ticket.id}/photo/${photo.id}`, headers: { authorization: `Bearer ${token}` } }} style={s.photo} resizeMode="cover" /> : <View style={s.photoPlaceholder}><Text style={s.ticketMeta}>Photo from supervisor unavailable</Text></View>}
        <View style={s.note}><Text style={s.noteText}>{ticket.description}</Text></View>
      </> : ticket.status === 'ACCEPTED' ? <>
        <Text style={s.machineTitle}>Diagnosis and ETA</Text><Text style={s.hint}>{machineLabel(ticket.asset)} · {ticket.ticketNo}</Text>
        <Text style={s.fieldLabel}>Likely cause</Text><View style={s.chips}>{likelyCauses.map((item) => <Chip key={item} label={item} selected={cause === item} onPress={() => setCause(item)} />)}</View>
        <Text style={s.fieldLabel}>What did you find?</Text><TextInput style={[s.input, s.finding]} multiline placeholder="Describe the issue and planned repair" placeholderTextColor={c.muted} value={finding} onChangeText={setFinding} />
        <Text style={s.fieldLabel}>Estimated fix time</Text><View style={s.chips}>{[[15, '15 min'], [30, '30 min'], [60, '1 hr'], [120, '2 hr'], [0, 'Custom']].map(([value, label]) => <Chip key={String(value)} label={String(label)} selected={eta === value} onPress={() => setEta(Number(value))} />)}</View>
        {eta === 0 && <TextInput style={s.input} keyboardType="number-pad" placeholder="Minutes" placeholderTextColor={c.muted} value={customEta} onChangeText={setCustomEta} />}
        <Pressable style={s.toggle} onPress={() => setSpare((value) => !value)}><Text style={s.noteText}>Spare part needed</Text><Text style={[s.noteText, { color: c.yellow }]}>{spare ? 'Yes' : 'No'}</Text></Pressable>
        <Text style={s.hint}>The supervisor and owner will see the ETA when you start the timer.</Text>
      </> : <>
        <View style={s.ticketHeading}><Text style={s.hint}>{ticket.ticketNo} · {machineLabel(ticket.asset)}</Text><Text style={[s.badgeText, { color: c.blue }]}>{ticket.status === 'REPAIR_IN_PROGRESS' ? 'IN REPAIR' : ticket.status === 'RESOLVED_BY_TECH' ? 'AWAITING SUPERVISOR' : 'DONE'}</Text></View>
        {ticket.status === 'REPAIR_IN_PROGRESS' && <><Text style={[s.hint, { textAlign: 'center', marginTop: 28 }]}>Time left to fix</Text><Text numberOfLines={1} adjustsFontSizeToFit style={s.repairCountdown}>{clock(remaining)}</Text><Text style={[s.hint, { textAlign: 'center' }]}>{ticket.etaAt ? `Machine back by ${new Date(ticket.etaAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'ETA pending'}</Text>
        <View style={s.progressTrack}><View style={[s.progressBar, { width: `${progress}%`, backgroundColor: remaining > 0 ? c.blue : c.yellow }]} /></View></>}
        <View style={s.note}><Text style={s.ticketName}>Diagnosis</Text><Text style={s.noteText}>{ticket.diagnosis || 'No diagnosis recorded'}</Text></View>
        <View style={s.note}><Text style={s.ticketName}>Timeline</Text>{ticket.events?.map((event, index) => <Text key={`${event.createdAt}-${index}`} style={s.noteText}>{new Date(event.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}  {event.type.replaceAll('_', ' ').toLowerCase()}{event.type === 'TICKET_TRANSFERRED' ? ` to ${event.details?.toTechnicianName || 'another technician'}: ${event.details?.reason || ''}` : event.type === 'ETA_REVISED' ? `: ${event.details?.reason || 'ETA changed'}` : ''}</Text>)}</View>
        {revising && <><TextInput style={s.input} keyboardType="number-pad" placeholder="New ETA in minutes" placeholderTextColor={c.muted} value={revisedEta} onChangeText={setRevisedEta} /><TextInput style={[s.input, s.finding]} multiline placeholder="Reason for extending the ETA" placeholderTextColor={c.muted} value={etaReason} onChangeText={setEtaReason} /></>}
        {ticket.status === 'REPAIR_IN_PROGRESS' && <><Text style={s.fieldLabel}>What was the issue and how was it fixed?</Text><TextInput style={[s.input, s.finding]} multiline placeholder="Describe the issue, repair and checks performed" placeholderTextColor={c.muted} value={resolution} onChangeText={setResolution} /></>}
      </>}
      {['ACCEPTED', 'REPAIR_IN_PROGRESS'].includes(ticket.status) && transferring && <View style={s.note}><Text style={s.ticketName}>Transfer to technician</Text><Text style={s.hint}>Select someone from this factory. They get a new acceptance timer. Downtime continues.</Text><View style={s.chips}>{technicians.map((item) => <Chip key={item.id} label={item.user.name || item.user.email} selected={transferTo === item.id} onPress={() => setTransferTo(item.id)} />)}</View>{technicians.length === 0 && <Text style={s.hint}>No other technician is available for this factory.</Text>}<TextInput style={s.input} placeholder="Reason for transfer" placeholderTextColor={c.muted} multiline value={transferReason} onChangeText={setTransferReason} /><Button label="Confirm transfer" disabled={busy || !transferTo || transferReason.trim().length < 5} onPress={() => onTransfer(transferTo, transferReason.trim())} /></View>}
    </ScrollView>
    {ticket.status === 'RAISED' ? <View><Button label={busy ? 'Accepting…' : 'Accept ticket'} color={c.green} disabled={busy} onPress={onAccept} /><Pressable onPress={onBack} style={s.secondaryLink}><Text style={s.hint}>Can't take this one</Text></Pressable></View> : ticket.status === 'ACCEPTED' ? <View><Button label={busy ? 'Starting…' : 'Start repair timer'} disabled={busy || finding.trim().length < 5 || !Number.isInteger(minutes) || minutes < 1} onPress={() => onDiagnose(`[${cause}] ${finding.trim()} Spare part needed: ${spare ? 'Yes' : 'No'}.`, minutes)} /><Button label={transferring ? 'Cancel transfer' : 'Transfer ticket'} color={c.panel} disabled={busy} onPress={() => setTransferring((value) => !value)} /></View> : ticket.status === 'REPAIR_IN_PROGRESS' ? <View><Button label={revising ? 'Save revised ETA' : 'Revise ETA'} color={c.blue} disabled={busy || revising && (!Number.isInteger(Number(revisedEta)) || Number(revisedEta) < 1 || etaReason.trim().length < 5)} onPress={() => { if (revising) { onRevise(Number(revisedEta), etaReason.trim()); setRevising(false); } else setRevising(true); }} /><Button label={busy ? 'Updating…' : 'Mark resolved'} color={c.green} disabled={busy || resolution.trim().length < 5} onPress={() => onResolve(resolution.trim())} /><Button label={transferring ? 'Cancel transfer' : 'Transfer ticket'} color={c.panel} disabled={busy} onPress={() => setTransferring((value) => !value)} /></View> : <Button label="Back to my tickets" color={c.panel} onPress={onBack} />}
  </View>;
}

const s = {
  screen: { flex: 1, backgroundColor: c.bg } as const,
  topBar: { minHeight: 76, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line, justifyContent: 'center' as const, gap: 4 },
  topBarBottom: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, gap: 12 },
  topIdentity: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 9 }, logo: { width: 28, height: 28, borderRadius: 6, backgroundColor: c.panel },
  topTitle: { color: c.white, fontSize: 19, fontWeight: '700' as const }, topAction: { color: c.muted, fontSize: 14, fontWeight: '700' as const },
  scroll: { flex: 1, paddingHorizontal: 15 }, greeting: { color: c.white, fontSize: 21, fontWeight: '800' as const, marginTop: 22, marginBottom: 16 },
  tabs: { flexDirection: 'row' as const, gap: 7 }, tab: { flex: 1, minHeight: 46, alignItems: 'center' as const, justifyContent: 'center' as const, borderRadius: 9, paddingHorizontal: 4, backgroundColor: c.panel }, tabSelected: { backgroundColor: c.yellow }, tabText: { color: c.white, fontWeight: '700' as const, fontSize: 14 }, tabTextSelected: { color: c.bg },
  hint: { color: c.muted, fontSize: 13, marginTop: 12 }, error: { color: '#ff8f98', marginTop: 12 }, empty: { color: c.muted, fontSize: 14, marginTop: 22 },
  ticketRow: { backgroundColor: c.panel, borderRadius: 13, minHeight: 76, padding: 16, marginTop: 13, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 }, ticketName: { color: c.white, fontSize: 16, fontWeight: '800' as const }, ticketMeta: { color: c.muted, fontSize: 13, marginTop: 4 }, badge: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7 }, badgeText: { color: c.bg, fontWeight: '800' as const, fontSize: 12 },
  sectionTitle: { color: c.muted, fontSize: 14, marginTop: 24 }, metrics: { flexDirection: 'row' as const, gap: 10, marginTop: 16 }, metric: { flex: 1, minHeight: 88, backgroundColor: c.panel, padding: 16, borderRadius: 12 }, metricNumber: { color: c.white, fontSize: 24, fontWeight: '800' as const },
  detail: { flex: 1, paddingHorizontal: 15, paddingBottom: 10 }, back: { color: c.muted, paddingVertical: 10 }, ticketHeading: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, alignItems: 'center' as const }, priority: { color: c.bg, backgroundColor: c.yellow, padding: 5, borderRadius: 10 },
  countCircle: { width: 120, height: 120, borderRadius: 60, borderWidth: 7, borderColor: c.yellow, alignSelf: 'center' as const, alignItems: 'center' as const, justifyContent: 'center' as const, marginVertical: 18 }, countNumber: { color: c.white, fontSize: 28, fontWeight: '900' as const, width: 100, textAlign: 'center' as const }, machineTitle: { color: c.white, fontSize: 19, fontWeight: '800' as const, marginTop: 14 },
  photo: { height: 175, width: '100%' as const, borderRadius: 11, marginTop: 18 }, photoPlaceholder: { height: 175, borderRadius: 11, marginTop: 18, backgroundColor: c.panel2, justifyContent: 'center' as const, alignItems: 'center' as const }, note: { backgroundColor: c.panel, padding: 13, borderRadius: 11, marginTop: 11 }, noteText: { color: c.white, fontSize: 12, lineHeight: 18, marginTop: 3 },
  button: { borderRadius: 10, minHeight: 49, justifyContent: 'center' as const, alignItems: 'center' as const, marginTop: 9 }, buttonText: { color: c.bg, fontWeight: '800' as const, fontSize: 14 }, secondaryLink: { alignItems: 'center' as const, paddingVertical: 13 },
  fieldLabel: { color: c.white, fontSize: 12, fontWeight: '700' as const, marginTop: 22, marginBottom: 9 }, chips: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 6 }, chip: { backgroundColor: c.panel, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 }, chipText: { color: c.white, fontSize: 12, fontWeight: '700' as const }, input: { backgroundColor: c.panel, borderRadius: 10, padding: 13, color: c.white, minHeight: 48 }, finding: { minHeight: 100, textAlignVertical: 'top' as const }, toggle: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, backgroundColor: c.panel, borderRadius: 9, padding: 13, marginTop: 14 },
  repairCountdown: { color: c.white, fontSize: 58, fontWeight: '900' as const, textAlign: 'center' as const, marginTop: 2 }, progressTrack: { height: 7, backgroundColor: c.panel2, borderRadius: 5, marginTop: 26, marginBottom: 8 }, progressBar: { height: 7, borderRadius: 5 },
};
