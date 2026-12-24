import React from 'react';
import { API_URL } from '../src/config/api';
import { Alert, AppState, Image, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View, type ImageSourcePropType } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { TechnicianSettings } from './TechnicianSettings';
import { BrandLockup } from '../src/components/brand/BrandLockup';
import { ScreenTransition } from '../src/motion/ScreenTransition';
import { useNavigationLock } from '../src/motion/useNavigationLock';
import { useAndroidBack } from '../src/motion/useAndroidBack';
import { MotionPressable } from '../src/motion/Pressable';
import { StaggerItem } from '../src/motion/StaggerItem';
import { Skeleton } from '../src/motion/Skeleton';
import type { TransitionPreset } from '../src/motion/transitions';
import * as Haptics from 'expo-haptics';
import * as SecureStore from 'expo-secure-store';
import { compareMachinesByCode, machineLabel } from '@maintenance/api-client';

type Call = <T,>(path: string, init?: RequestInit) => Promise<T>;
type Site = { id: string; name: string; code: string };
type Asset = { id: string; name: string; machineCode: string | null; status: string; siteId: string; site: Pick<Site, 'name' | 'code'> };
type Ticket = {
  id: string; ticketNo: string; status: string; priority: string; description: string; createdAt: string;
  brokenSince: string; acceptedAt: string | null; resolvedAt: string | null; etaAt: string | null; etaMinutes: number | null;
  acceptDeadlineAt: string; diagnosis: string | null; site: Site; asset: { id: string; name: string; machineCode: string | null; status: string };
  raisedBy: { id: string }; responsibleSupervisor: { id: string; user: { name: string | null; email: string } }; assignedTo: { id: string; user: { name: string | null; email: string; phone: string | null } } | null;
  events: { type: string; createdAt: string; details?: { reason?: string; resolution?: string; toTechnicianName?: string; toSupervisorId?: string; toSupervisorName?: string; note?: string } }[]; attachments: { id: string }[];
};
type List = { items: Ticket[]; serverTime: string };
type ViewName = 'list' | 'raise' | 'detail' | 'settings' | 'success';
type Filter = 'Open' | 'To verify' | 'Closed';

const c = { bg: '#111827', panel: '#202b3d', panel2: '#364153', white: '#f7f9ff', muted: '#9cb4d2', yellow: '#ffc228', green: '#1bc965', blue: '#37c4fa', red: '#f36b72', line: '#364152' };
const sortMachines = compareMachinesByCode;
const time = (ms: number) => { const seconds = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; };
const timeOfDay = (value: string) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function Button({ label, onPress, color = c.yellow, disabled = false }: { label: string; onPress: () => void; color?: string; disabled?: boolean }) { return <MotionPressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button, { backgroundColor: color, opacity: disabled ? 0.5 : 1 }]}><Text style={s.buttonText}>{label}</Text></MotionPressable>; }

export function SupervisorWorkspace({ call, token, sites, siteId, membershipId, logoSource, pushStatus, deepTicketId, onClearDeepTicket, onSignOut }: { call: Call; token: string; sites: Site[]; siteId: string; membershipId: string; logoSource?: ImageSourcePropType; pushStatus: string; deepTicketId?: string; onClearDeepTicket: () => void; onSignOut: () => void }) {
  const [view, setView] = React.useState<ViewName>('list');
  const navigationLock = useNavigationLock();
  const [motion, setMotion] = React.useState<{ preset: TransitionPreset; direction: 'forward' | 'back' }>({ preset: 'none', direction: 'forward' });
  const [closingRaise, setClosingRaise] = React.useState(false);
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);
  const navigate = (next: ViewName, direction: 'forward' | 'back' = 'forward') => navigationLock(() => {
    if (view === 'raise') {
      setClosingRaise(true);
      closeTimer.current = setTimeout(() => { setClosingRaise(false); setMotion({ preset: next === 'success' ? 'fadeThrough' : 'crossFade', direction }); setView(next); }, 280);
      return;
    }
    setMotion({ preset: next === 'success' || view === 'success' ? 'fadeThrough' : next === 'raise' ? 'modalSheet' : 'forwardSlide', direction });
    setView(next);
  });
  const [filter, setFilter] = React.useState<Filter>('Open');
  const [tickets, setTickets] = React.useState<Ticket[]>([]);
  const [selected, setSelected] = React.useState<Ticket | null>(null);
  const [createdNo, setCreatedNo] = React.useState('');
  const [now, setNow] = React.useState(Date.now());
  const [offset, setOffset] = React.useState(0);
  const [refreshing, setRefreshing] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [handoffNotice, setHandoffNotice] = React.useState<{ ticket: Ticket; note: string | null } | null>(null);
  const checkingHandoff = React.useRef(false);
  const checkHandoff = React.useCallback(async (items: Ticket[]) => {
    if (checkingHandoff.current || AppState.currentState !== 'active') return;
    const pending = items.flatMap((ticket) => ticket.events.filter((event) => event.type === 'SUPERVISOR_HANDOFF' && event.details?.toSupervisorId === membershipId && Date.now() - Date.parse(event.createdAt) < 24 * 60 * 60_000).map((event) => ({ ticket, event }))).sort((a, b) => Date.parse(b.event.createdAt) - Date.parse(a.event.createdAt))[0];
    if (!pending) return;
    checkingHandoff.current = true;
    try {
      const key = `supervisor-handoff-${membershipId}`;
      const id = `${pending.ticket.id}:${pending.event.createdAt}`;
      const seen = Platform.OS === 'web' ? globalThis.localStorage?.getItem(key) : await SecureStore.getItemAsync(key);
      if (seen === id) return;
      if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, id); else await SecureStore.setItemAsync(key, id);
      setHandoffNotice({ ticket: pending.ticket, note: pending.event.details?.note ?? null });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
    } catch {
      // A storage failure should not hide a handover from the incoming supervisor.
      setHandoffNotice({ ticket: pending.ticket, note: pending.event.details?.note ?? null });
    } finally { checkingHandoff.current = false; }
  }, [membershipId]);
  const load = React.useCallback(async () => { try { const result = await call<List>('/tickets?limit=100'); const mine = result.items.filter((ticket) => ticket.responsibleSupervisor?.id === membershipId && (!siteId || ticket.site.id === siteId)); setTickets(mine); void checkHandoff(mine); setOffset(Date.parse(result.serverTime) - Date.now()); setError(''); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load tickets'); } finally { setRefreshing(false); setLoading(false); } }, [call, membershipId, siteId, checkHandoff]);
  React.useEffect(() => { void load(); const timer = setInterval(() => void load(), 5_000); return () => clearInterval(timer); }, [load]);
  React.useEffect(() => { const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void load(); }); return () => subscription.remove(); }, [load]);
  React.useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  React.useEffect(() => { if (!deepTicketId) return; void call<Ticket>(`/tickets/${deepTicketId}`).then((ticket) => { setSelected(ticket); setView('detail'); }).catch(() => undefined); }, [deepTicketId, call]);
  React.useEffect(() => { if (view !== 'detail' || !selected) return; const timer = setInterval(() => void call<Ticket>(`/tickets/${selected.id}`).then(setSelected).catch(() => undefined), 5_000); return () => clearInterval(timer); }, [view, selected?.id, call]);
  const open = async (ticket: Ticket) => { setSelected(ticket); navigate('detail'); try { setSelected(await call<Ticket>(`/tickets/${ticket.id}`)); } catch (cause) { Alert.alert('Could not open ticket', cause instanceof Error ? cause.message : 'Request failed'); } };
  const back = () => { onClearDeepTicket(); navigate('list', 'back'); setSelected(null); void load(); };
  useAndroidBack(view !== 'list', back);
  const openRows = tickets.filter((ticket) => ['RAISED', 'ACCEPTED', 'REPAIR_IN_PROGRESS'].includes(ticket.status));
  const verifyRows = tickets.filter((ticket) => ticket.status === 'RESOLVED_BY_TECH');
  const closedRows = tickets.filter((ticket) => ticket.status === 'CLOSED');
  const rows = filter === 'Open' ? openRows : filter === 'To verify' ? verifyRows : closedRows;
  const title = view === 'raise' ? 'Raise ticket' : view === 'settings' ? 'Settings' : view === 'detail' ? selected?.status === 'RESOLVED_BY_TECH' ? 'Verify and close' : 'Repair status' : 'My tickets';
  return <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
    <View style={s.topBar}><BrandLockup compact /><View style={s.topBarBottom}><Text numberOfLines={1} style={s.topTitle}>{title}</Text><Pressable accessibilityRole="button" onPress={() => view === 'list' ? navigate('settings') : back()}><Text style={s.topAction}>{view === 'list' ? 'More  ⋯' : 'Back'}</Text></Pressable></View></View>
    <ScreenTransition key={view} preset={motion.preset} direction={motion.direction} exiting={closingRaise}>{view === 'settings' ? <TechnicianSettings call={call} sites={sites} pushStatus={pushStatus} onSignOut={onSignOut} /> : view === 'raise' ? <RaiseForm call={call} sites={sites} siteId={siteId} onCreated={(ticket) => { setCreatedNo(ticket.ticketNo); navigate('success'); void load(); }} /> : view === 'success' ? <View style={s.success}><Text style={s.successIcon}>✓</Text><Text style={s.title}>Ticket raised</Text><Text style={s.muted}>{createdNo} has been sent to technicians. The acceptance countdown has started.</Text><Button label="View my tickets" onPress={back} /></View> : view === 'detail' && selected ? <TicketStatus ticket={selected} membershipId={membershipId} token={token} now={now + offset} call={call} onUpdated={(ticket) => { setSelected(ticket); void load(); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); }} onBack={back} /> : <View style={s.flex}>
      <ScrollView style={s.scroll} refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.yellow} onRefresh={() => { setRefreshing(true); void load(); }} />}>
        <Text style={s.title}>My tickets</Text><Text style={s.muted}>{siteId ? sites.find((site) => site.id === siteId)?.name : 'All sites'} · Supervisor</Text>
        <View style={s.metrics}><View style={s.metric}><Text style={[s.metricValue, { color: c.red }]}>{tickets.filter((ticket) => ticket.status === 'RAISED' || ticket.status === 'ACCEPTED').length}</Text><Text style={s.muted}>Broken</Text></View><View style={s.metric}><Text style={[s.metricValue, { color: c.yellow }]}>{tickets.filter((ticket) => ticket.status === 'REPAIR_IN_PROGRESS').length}</Text><Text style={s.muted}>In repair</Text></View><View style={s.metric}><Text style={[s.metricValue, { color: c.green }]}>{verifyRows.length}</Text><Text style={s.muted}>To verify</Text></View></View>
        <View style={s.tabs}>{(['Open', 'To verify', 'Closed'] as const).map((item) => <Pressable key={item} onPress={() => { setFilter(item); void Haptics.selectionAsync().catch(() => undefined); }} style={[s.tab, filter === item && s.tabActive]}><Text style={[s.tabText, filter === item && s.tabTextActive]}>{item}</Text></Pressable>)}</View>
        {error && <Text style={s.error}>{error}</Text>}
        {loading ? <Skeleton rows={3} /> : rows.length === 0 ? <Text style={s.empty}>No {filter.toLowerCase()} tickets right now.</Text> : rows.map((ticket, index) => { const remaining = ticket.status === 'RAISED' ? Date.parse(ticket.acceptDeadlineAt) - now - offset : ticket.etaAt ? Date.parse(ticket.etaAt) - now - offset : 0; const label = ticket.status === 'RAISED' ? `${time(remaining)} left` : ticket.status === 'REPAIR_IN_PROGRESS' ? `${time(remaining)} left` : ticket.status === 'RESOLVED_BY_TECH' ? 'VERIFY' : ticket.status === 'ACCEPTED' ? 'Diagnosing' : 'CLOSED'; return <StaggerItem index={index} key={ticket.id}><MotionPressable accessibilityRole="button" onPress={() => void open(ticket)} style={s.ticketRow}><View style={s.flex}><Text style={s.ticketName}>{machineLabel(ticket.asset)}</Text><Text style={s.muted}>{ticket.ticketNo} · {ticket.status === 'RAISED' ? 'waiting for technician' : ticket.status === 'REPAIR_IN_PROGRESS' ? `${ticket.assignedTo?.user.name || 'Technician'} repairing` : ticket.status === 'RESOLVED_BY_TECH' ? 'fixed by technician' : ticket.status.toLowerCase()}</Text></View><View style={[s.badge, { backgroundColor: ticket.status === 'REPAIR_IN_PROGRESS' ? c.blue : ticket.status === 'RESOLVED_BY_TECH' ? c.green : c.yellow }]}><Text style={s.badgeText}>{label}</Text></View></MotionPressable></StaggerItem>; })}
      </ScrollView><View style={s.footer}><Button label="Raise new ticket" onPress={() => navigate('raise')} /></View>
    </View>}</ScreenTransition>
    <Modal visible={!!handoffNotice} transparent animationType="fade" onRequestClose={() => setHandoffNotice(null)}><View style={[s.modalBackdrop, { justifyContent: 'center', padding: 20 }]}><View style={[s.modalSheet, { borderRadius: 18, gap: 12 }]}><Text style={s.title}>Ticket handed over to you</Text><Text style={s.ticketName}>{handoffNotice ? machineLabel(handoffNotice.ticket.asset) : ''}</Text><Text style={s.muted}>{handoffNotice?.ticket.ticketNo} · {handoffNotice?.ticket.site.name}</Text><Text style={s.cardText}>You can follow the repair and verify the machine when the technician resolves it.</Text>{handoffNotice?.note && <View style={s.infoCard}><Text style={s.fieldLabel}>Handover note</Text><Text style={s.cardText}>{handoffNotice.note}</Text></View>}<Button label="View ticket" onPress={() => { const ticket = handoffNotice?.ticket; setHandoffNotice(null); if (ticket) void open(ticket); }} /><Button label="Later" color={c.panel2} onPress={() => setHandoffNotice(null)} /></View></View></Modal>
  </SafeAreaView>;
}

function RaiseForm({ call, sites, siteId, onCreated }: { call: Call; sites: Site[]; siteId: string; onCreated: (ticket: Ticket) => void }) {
  const [assets, setAssets] = React.useState<Asset[]>([]);
  const [assetId, setAssetId] = React.useState('');
  const [picker, setPicker] = React.useState(false);
  const [scanning, setScanning] = React.useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [photo, setPhoto] = React.useState<ImagePicker.ImagePickerAsset | null>(null);
  const [description, setDescription] = React.useState('');
  const [priority, setPriority] = React.useState<'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL'>('HIGH');
  const [technicians, setTechnicians] = React.useState<{ id: string; user: { name: string | null; email: string }; _count?: { assignedTickets: number } }[]>([]);
  const [technicianIds, setTechnicianIds] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const scanHandled = React.useRef(false);
  React.useEffect(() => { const code = sites.find((site) => site.id === siteId)?.code; void call<Asset[]>(`/assets${code ? `?siteCode=${encodeURIComponent(code)}` : ''}`).then(setAssets).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not load machines')); }, [call, siteId, sites]);
  const chosen = assets.find((asset) => asset.id === assetId);
  const orderedAssets = React.useMemo(() => [...assets].sort(sortMachines), [assets]);
  React.useEffect(() => { setTechnicianIds([]); if (!chosen) { setTechnicians([]); return; } void call<typeof technicians>(`/users/technicians?siteId=${encodeURIComponent(chosen.siteId)}`).then(setTechnicians).catch((cause: unknown) => { setTechnicians([]); setError(cause instanceof Error ? cause.message : 'Could not load technicians'); }); }, [call, chosen?.siteId]);
  async function choosePhoto(camera: boolean) { try { const result = camera ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.75 }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75 }); if (!result.canceled && result.assets[0]) { const resized = await ImageManipulator.manipulateAsync(result.assets[0].uri, [{ resize: { width: 1280 } }], { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG }); setPhoto({ ...result.assets[0], uri: resized.uri, mimeType: 'image/jpeg', fileName: 'ticket.jpg' }); } } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not use the camera'); } }
  async function submit() { if (!chosen || !photo || description.trim().length < 5 || busy) return; setBusy(true); setError(''); try { const form = new FormData(); form.append('assetId', chosen.id); form.append('description', description.trim()); form.append('priority', priority); if (technicianIds.length) form.append('technicianIds', JSON.stringify(technicianIds)); if (Platform.OS === 'web') { const response = await fetch(photo.uri); form.append('photo', await response.blob(), 'ticket.jpg'); } else form.append('photo', new File(photo.uri), 'ticket.jpg'); const ticket = await call<Ticket>('/tickets', { method: 'POST', body: form }); onCreated(ticket); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not raise ticket'); } finally { setBusy(false); } }
  async function handleScan(data: string) {
    if (scanHandled.current) return;
    scanHandled.current = true;
    setScanning(false);
    const found = /^maintenance:\/\/asset\/([0-9a-f-]{36})$/i.exec(data.trim());
    if (!found) { Alert.alert('Invalid machine QR', 'Scan a QR label generated from the Assets page.'); return; }
    try {
      const asset = assets.find((item) => item.id === found[1]) ?? await call<Asset>(`/assets/${found[1]}`);
      setAssets((current) => current.some((item) => item.id === asset.id) ? current : [...current, asset]);
      setAssetId(asset.id);
    } catch { Alert.alert('Machine not found', 'This machine is not available to your account.'); }
  }
  if (scanning) return <View style={s.flex}><CameraView style={s.flex} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => void handleScan(data)} /><Button label="Cancel scan" color={c.panel} onPress={() => setScanning(false)} /></View>;
  return <View style={s.flex}><ScrollView style={s.scroll} contentContainerStyle={{ paddingBottom: 20 }}><Text style={s.title}>Raise ticket</Text><Text style={s.muted}>Tell the technician what broke</Text>
    <Text style={s.fieldLabel}>Machine</Text><Pressable accessibilityRole="button" onPress={() => setPicker(true)} style={s.selectRow}><Text style={s.inputText}>{chosen ? `${machineLabel(chosen)} · ${chosen.site.name}` : 'Choose a machine'}</Text><Text style={s.muted}>Change</Text></Pressable>
    <Pressable accessibilityRole="button" style={s.outlineButton} onPress={async () => { if (!cameraPermission?.granted) { const result = await requestCameraPermission(); if (!result.granted) return; } scanHandled.current = false; setScanning(true); }}><Text style={s.outlineText}>Scan machine QR code instead</Text></Pressable>
    <Text style={s.fieldLabel}>Photo</Text><Pressable accessibilityRole="button" onPress={() => Alert.alert('Machine photo', 'Choose how to add the photo', [{ text: 'Take photo', onPress: () => void choosePhoto(true) }, { text: 'Choose from gallery', onPress: () => void choosePhoto(false) }, { text: 'Cancel', style: 'cancel' }])} style={s.photoInput}>{photo ? <Image source={{ uri: photo.uri }} style={s.photoPreview} /> : <Text style={s.photoPrompt}>Tap to take a photo of the machine</Text>}</Pressable>
    <Text style={s.fieldLabel}>Reason for breakdown</Text><TextInput style={[s.textInput, s.description]} multiline value={description} onChangeText={setDescription} placeholder="Describe what happened" placeholderTextColor={c.muted} />
    <Text style={s.fieldLabel}>Priority</Text><View style={s.priorityRow}>{([['LOW', 'Low'], ['NORMAL', 'Medium'], ['HIGH', 'High'], ['CRITICAL', 'Critical']] as const).map(([value, label]) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: priority === value }} onPress={() => setPriority(value)} style={[s.priorityChip, priority === value && s.priorityActive]}><Text style={[s.priorityText, priority === value && s.priorityTextActive]}>{label}</Text></Pressable>)}</View>
    <Text style={s.fieldLabel}>Send to technicians</Text><Text style={s.muted}>Leave all unselected to notify every technician at this factory.</Text>{technicians.map((technician) => <Pressable key={technician.id} accessibilityRole="checkbox" accessibilityState={{ checked: technicianIds.includes(technician.id) }} onPress={() => setTechnicianIds((ids) => ids.includes(technician.id) ? ids.filter((id) => id !== technician.id) : [...ids, technician.id])} style={s.selectRow}><Text style={s.inputText}>{technician.user.name || technician.user.email}{(technician._count?.assignedTickets ?? 0) > 0 ? ' (Occupied)' : ''}</Text><Text style={s.muted}>{technicianIds.includes(technician.id) ? 'Selected' : 'Select'}</Text></Pressable>)}
    {error && <Text style={s.error}>{error}</Text>}
  </ScrollView><View style={s.footer}><Button label={busy ? 'Sending…' : 'Send to technicians'} disabled={busy || !chosen || !photo || description.trim().length < 5} onPress={() => void submit()} /></View>
    <Modal visible={picker} transparent animationType="slide" onRequestClose={() => setPicker(false)}><View style={s.modalBackdrop}><View style={s.modalSheet}><Text style={s.title}>Choose a machine</Text><ScrollView>{orderedAssets.map((asset) => <Pressable key={asset.id} onPress={() => { setAssetId(asset.id); setPicker(false); }} style={s.ticketRow}><Text style={s.ticketName}>{machineLabel(asset)}</Text><Text style={s.muted}>{asset.site.name}</Text></Pressable>)}</ScrollView><Button label="Cancel" color={c.panel2} onPress={() => setPicker(false)} /></View></View></Modal>
  </View>;
}

function TicketStatus({ ticket, membershipId, token, now, call, onUpdated, onBack }: { ticket: Ticket; membershipId: string; token: string; now: number; call: Call; onUpdated: (ticket: Ticket) => void; onBack: () => void }) {
  const [note, setNote] = React.useState(''); const [busy, setBusy] = React.useState(false);
  const [handoffOpen, setHandoffOpen] = React.useState(false);
  const [supervisors, setSupervisors] = React.useState<{ id: string; user: { name: string | null; email: string } }[]>([]);
  const [handoffTo, setHandoffTo] = React.useState('');
  const [handoffNote, setHandoffNote] = React.useState('');
  const isResponsible = ticket.responsibleSupervisor?.id === membershipId;
  async function openHandoff() { setHandoffOpen(true); try { setSupervisors((await call<typeof supervisors>(`/users/supervisors?siteId=${encodeURIComponent(ticket.site.id)}`)).filter((item) => item.id !== membershipId)); } catch (cause) { Alert.alert('Could not load supervisors', cause instanceof Error ? cause.message : 'Request failed'); } }
  async function handoff() { if (!handoffTo || busy) return; setBusy(true); try { const updated = await call<Ticket>(`/tickets/${ticket.id}/supervisor-handoff`, { method: 'POST', body: JSON.stringify({ supervisorId: handoffTo, ...(handoffNote.trim() ? { note: handoffNote.trim() } : {}) }) }); onUpdated(updated); Alert.alert('Ticket handed over', `${updated.responsibleSupervisor.user.name || updated.responsibleSupervisor.user.email} can now follow and close this ticket.`); onBack(); } catch (cause) { Alert.alert('Could not hand over ticket', cause instanceof Error ? cause.message : 'Request failed'); } finally { setBusy(false); } }
  const technician = ticket.assignedTo?.user.name || 'technician';
  const remaining = ticket.etaAt ? Date.parse(ticket.etaAt) - now : 0;
  const progress = ticket.etaMinutes ? Math.max(0, Math.min(100, 100 - remaining / (ticket.etaMinutes * 60_000) * 100)) : 0;
  const resolved = ticket.status === 'RESOLVED_BY_TECH'; const closed = ticket.status === 'CLOSED'; const resolution = ticket.events?.find((event) => event.type === 'TICKET_RESOLVED')?.details?.resolution;
  async function action(kind: 'close' | 'reopen') { setBusy(true); try { if (kind === 'close' && note.trim()) await call(`/tickets/${ticket.id}/comments`, { method: 'POST', body: JSON.stringify({ body: note.trim() }) }); const updated = await call<Ticket>(`/tickets/${ticket.id}/${kind}`, { method: 'POST' }); onUpdated(updated); Alert.alert(kind === 'close' ? 'Ticket closed' : 'Ticket reopened', kind === 'close' ? 'The machine is confirmed running.' : 'Technicians have been alerted again.'); onBack(); } catch (cause) { Alert.alert('Could not update ticket', cause instanceof Error ? cause.message : 'Request failed'); } finally { setBusy(false); } }
  return <View style={s.flex}><ScrollView style={s.scroll}><View style={s.detailHeader}><Text style={s.muted}>{ticket.ticketNo} · {machineLabel(ticket.asset)}</Text><Text style={[s.statusBadge, { backgroundColor: resolved || closed ? c.green : c.blue }]}>{resolved ? 'FIXED' : ticket.status === 'REPAIR_IN_PROGRESS' ? 'IN REPAIR' : ticket.status}</Text></View>
    {closed ? <><Text style={s.title}>Ticket closed</Text><Text style={s.muted}>Machine running since {ticket.resolvedAt ? timeOfDay(ticket.resolvedAt) : 'resolution'}</Text></> : resolved ? <><Text style={s.title}>{technician} says it is fixed</Text><Text style={s.muted}>Resolved at {ticket.resolvedAt ? timeOfDay(ticket.resolvedAt) : '—'}</Text></> : ticket.status === 'REPAIR_IN_PROGRESS' ? <><Text style={s.centerHint}>Expected back up in</Text><Text style={s.bigTimer}>{time(remaining)}</Text><Text style={s.centerHint}>Estimated by {technician}{ticket.etaAt ? ` at ${timeOfDay(ticket.etaAt)}` : ''}</Text><View style={s.progressTrack}><View style={[s.progressFill, { width: `${progress}%` }]} /></View></> : <><Text style={s.title}>{ticket.status === 'RAISED' ? 'Waiting for a technician' : 'Technician is diagnosing'}</Text><Text style={s.muted}>{ticket.status === 'RAISED' ? `Acceptance window: ${time(Date.parse(ticket.acceptDeadlineAt) - now)} left` : `${technician} is checking the machine`}</Text></>}
    {ticket.diagnosis && <View style={s.infoCard}><Text style={s.cardTitle}>Diagnosis</Text><Text style={s.cardText}>{ticket.diagnosis}</Text></View>}
    {resolution && <View style={s.infoCard}><Text style={s.cardTitle}>Technician repair notes</Text><Text style={s.cardText}>{resolution}</Text></View>}
    {resolved ? <><View style={s.infoCard}><View style={s.infoRow}><Text style={s.cardText}>Downtime</Text><Text style={s.cardTitle}>{time((ticket.resolvedAt ? Date.parse(ticket.resolvedAt) : now) - Date.parse(ticket.brokenSince))}</Text></View><View style={s.infoRow}><Text style={s.cardText}>Machine status</Text><Text style={[s.cardTitle, { color: c.green }]}>Running</Text></View></View><Text style={s.fieldLabel}>Add a note (optional)</Text><TextInput style={[s.textInput, s.description]} multiline value={note} onChangeText={setNote} placeholder="Machine checked and running normally" placeholderTextColor={c.muted} /></> : <View style={s.infoCard}><Text style={s.cardTitle}>Timeline</Text>{ticket.events?.map((event, index) => <Text key={`${event.createdAt}-${index}`} style={s.cardText}>{timeOfDay(event.createdAt)}  {event.type.replaceAll('_', ' ').toLowerCase()}{event.type === 'TICKET_TRANSFERRED' ? ` to ${event.details?.toTechnicianName || 'another technician'}: ${event.details?.reason || ''}` : event.type === 'ETA_REVISED' ? `: ${event.details?.reason || 'ETA changed'}` : ''}</Text>)}</View>}
    {ticket.events?.filter((event) => event.type === 'SUPERVISOR_HANDOFF').map((event, index) => <Text key={`handoff-${index}`} style={s.muted}>Handed over to {event.details?.toSupervisorName || 'another supervisor'} at {timeOfDay(event.createdAt)}{event.details?.note ? ` · ${event.details.note}` : ''}</Text>)}
    {!closed && <View style={s.infoCard}><Text style={s.cardTitle}>Shift handover</Text><Text style={s.cardText}>Current supervisor: {ticket.responsibleSupervisor?.user.name || ticket.responsibleSupervisor?.user.email}</Text>{isResponsible && !handoffOpen && <Button label="Hand over to next supervisor" color={c.yellow} onPress={() => void openHandoff()} />}{isResponsible && handoffOpen && <><Text style={s.fieldLabel}>Incoming supervisor</Text>{supervisors.map((person) => <Pressable key={person.id} accessibilityRole="radio" accessibilityState={{ selected: handoffTo === person.id }} onPress={() => setHandoffTo(person.id)} style={s.selectRow}><Text style={s.inputText}>{person.user.name || person.user.email}</Text><Text style={s.muted}>{handoffTo === person.id ? 'Selected' : 'Select'}</Text></Pressable>)}{supervisors.length === 0 && <Text style={s.muted}>No other supervisor is assigned to this unit.</Text>}<Text style={s.fieldLabel}>Handover note (optional)</Text><TextInput style={s.textInput} value={handoffNote} onChangeText={setHandoffNote} placeholder="What should the next supervisor know?" placeholderTextColor={c.muted} /><Button label={busy ? 'Handing over…' : 'Confirm handover'} disabled={busy || !handoffTo} onPress={() => void handoff()} /><Button label="Cancel" color={c.panel2} onPress={() => setHandoffOpen(false)} /></>}</View>}
  </ScrollView><View style={s.footer}>{resolved && isResponsible ? <><Button label={busy ? 'Closing…' : 'Confirm and close ticket'} color={c.green} disabled={busy} onPress={() => void action('close')} /><Button label="Problem is back, reopen" color={c.panel} disabled={busy} onPress={() => Alert.alert('Reopen this ticket?', 'This will notify technicians again and restart the acceptance timer.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Reopen', onPress: () => void action('reopen') }])} /></> : !resolved ? <Button label={`Call ${technician}`} color={c.panel} onPress={() => ticket.assignedTo?.user.phone ? void Linking.openURL(`tel:${ticket.assignedTo.user.phone}`).catch(() => Alert.alert('Could not open dialer', 'Check phone calling permissions.')) : Alert.alert('Phone number unavailable', 'Ask the owner to add this technician’s number on the web Users page.')} /> : null}</View></View>;
}

const s = {
  screen: { flex: 1, backgroundColor: c.bg } as const, flex: { flex: 1 }, scroll: { flex: 1, paddingHorizontal: 15 }, topBar: { minHeight: 74, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line, justifyContent: 'center' as const, gap: 4 }, topBarBottom: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, gap: 12 }, topIdentity: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 }, logo: { height: 26, width: 26, borderRadius: 6 }, topTitle: { color: c.white, fontSize: 15, fontWeight: '700' as const, flex: 1 }, topAction: { color: c.muted, fontSize: 13, fontWeight: '700' as const },
  title: { color: c.white, fontSize: 19, fontWeight: '800' as const, marginTop: 20 }, muted: { color: c.muted, fontSize: 11, marginTop: 5 }, error: { color: c.red, marginTop: 15 }, empty: { color: c.muted, marginTop: 28 }, metrics: { flexDirection: 'row' as const, gap: 8, marginTop: 15 }, metric: { flex: 1, backgroundColor: c.panel, padding: 12, borderRadius: 10 }, metricValue: { fontSize: 23, fontWeight: '900' as const }, tabs: { flexDirection: 'row' as const, gap: 7, marginTop: 14 }, tab: { flex: 1, backgroundColor: c.panel, borderRadius: 9, padding: 10, alignItems: 'center' as const }, tabActive: { backgroundColor: c.yellow }, tabText: { color: c.white, fontSize: 12, fontWeight: '700' as const }, tabTextActive: { color: c.bg },
  ticketRow: { backgroundColor: c.panel, borderRadius: 11, padding: 14, marginTop: 12, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 }, ticketName: { color: c.white, fontSize: 14, fontWeight: '800' as const }, badge: { borderRadius: 14, paddingHorizontal: 9, paddingVertical: 6 }, badgeText: { color: c.bg, fontSize: 10, fontWeight: '800' as const }, footer: { paddingHorizontal: 15, paddingBottom: 10, paddingTop: 8 }, button: { minHeight: 50, justifyContent: 'center' as const, alignItems: 'center' as const, borderRadius: 9, marginTop: 8 }, buttonText: { color: c.bg, fontSize: 14, fontWeight: '800' as const },
  fieldLabel: { color: c.white, fontSize: 12, fontWeight: '700' as const, marginTop: 20, marginBottom: 8 }, selectRow: { backgroundColor: c.panel, padding: 14, borderRadius: 9, flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const }, inputText: { color: c.white, fontSize: 12 }, outlineButton: { borderWidth: 1, borderColor: c.line, borderStyle: 'dashed' as const, borderRadius: 9, alignItems: 'center' as const, padding: 14, marginTop: 12 }, outlineText: { color: c.white, fontSize: 12 }, photoInput: { height: 140, backgroundColor: c.panel2, borderRadius: 10, justifyContent: 'center' as const, alignItems: 'center' as const }, photoPreview: { height: '100%' as const, width: '100%' as const, borderRadius: 10 }, photoPrompt: { color: c.white, fontSize: 12 }, textInput: { backgroundColor: c.panel, borderRadius: 10, color: c.white, padding: 13 }, description: { minHeight: 95, textAlignVertical: 'top' as const }, priorityRow: { flexDirection: 'row' as const, gap: 6 }, priorityChip: { backgroundColor: c.panel, borderRadius: 8, padding: 11 }, priorityActive: { backgroundColor: c.yellow }, priorityText: { color: c.white, fontSize: 12, fontWeight: '700' as const }, priorityTextActive: { color: c.bg },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,.65)', justifyContent: 'flex-end' as const }, modalSheet: { backgroundColor: c.bg, maxHeight: '70%' as const, padding: 15, borderTopLeftRadius: 18, borderTopRightRadius: 18 }, success: { flex: 1, justifyContent: 'center' as const, padding: 24, gap: 15 }, successIcon: { color: c.green, fontSize: 56, fontWeight: '900' as const },
  detailHeader: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, alignItems: 'center' as const, marginTop: 15 }, statusBadge: { color: c.bg, fontSize: 10, fontWeight: '800' as const, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 12 }, centerHint: { color: c.muted, fontSize: 12, textAlign: 'center' as const, marginTop: 16 }, bigTimer: { color: c.white, fontSize: 54, fontWeight: '900' as const, textAlign: 'center' as const }, progressTrack: { height: 8, backgroundColor: c.panel2, borderRadius: 5, marginTop: 24 }, progressFill: { height: 8, backgroundColor: c.blue, borderRadius: 5 }, infoCard: { backgroundColor: c.panel, borderRadius: 10, padding: 14, marginTop: 12 }, cardTitle: { color: c.white, fontSize: 13, fontWeight: '800' as const }, cardText: { color: c.white, fontSize: 12, lineHeight: 18, marginTop: 5 }, infoRow: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, marginVertical: 3 },
};
