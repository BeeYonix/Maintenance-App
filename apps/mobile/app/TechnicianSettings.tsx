import React from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { TransitionLab } from '../src/motion/TransitionLab';

type Call = <T,>(path: string, init?: RequestInit) => Promise<T>;
type Site = { id: string; name: string };
type Preferences = { siteId?: string | null; preferences?: { pushEvents?: Record<string, boolean> }; quietHoursStart?: string | null; quietHoursEnd?: string | null; timeZone?: string };
const colors = { background: '#111827', panel: '#202b3d', line: '#364152', text: '#f7f9ff', muted: '#9cb4d2', yellow: '#ffc228' };
const events = [
  ['ticket.created', 'New tickets'], ['ticket.reopened', 'Reopened tickets'], ['ticket.transferred', 'Transferred tickets'], ['ticket.escalated', 'Unaccepted tickets'],
  ['ticket.accepted', 'Ticket accepted'], ['ticket.eta_set', 'Repair ETA'], ['ticket.eta_revised', 'ETA extended'], ['ticket.eta_overrun', 'Overdue repairs'],
  ['ticket.resolved', 'Resolved tickets'], ['ticket.closed', 'Closed tickets'], ['ticket.supervisor_handoff', 'Shift handovers'],
] as const;

export function TechnicianSettings({ call, sites, pushStatus, onSignOut }: { call: Call; sites: Site[]; pushStatus: string; onSignOut: () => void }) {
  const [siteId, setSiteId] = React.useState('');
  const [rows, setRows] = React.useState<Preferences[]>([]);
  const [pushEvents, setPushEvents] = React.useState<Record<string, boolean>>({});
  const [quietStart, setQuietStart] = React.useState('');
  const [quietEnd, setQuietEnd] = React.useState('');
  const [zone, setZone] = React.useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [labTaps, setLabTaps] = React.useState(0);

  React.useEffect(() => { void call<Preferences[]>('/notification-preferences').then(setRows).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not load settings')); }, [call]);
  React.useEffect(() => {
    const current = rows.find((row) => (row.siteId || '') === siteId);
    setPushEvents(current?.preferences?.pushEvents ?? {});
    setQuietStart(current?.quietHoursStart ?? '');
    setQuietEnd(current?.quietHoursEnd ?? '');
    setZone(current?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC');
  }, [rows, siteId]);

  async function save() {
    setBusy(true); setError('');
    try {
      await call('/notification-preferences', { method: 'PUT', body: JSON.stringify({ ...(siteId ? { siteId } : {}), pushEvents, quietHoursStart: quietStart || null, quietHoursEnd: quietEnd || null, timeZone: zone }) });
      setRows(await call<Preferences[]>('/notification-preferences'));
      Alert.alert('Settings saved', 'Your notification preferences have been updated.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save settings'); }
    finally { setBusy(false); }
  }

  return <ScrollView style={s.scroll} contentContainerStyle={{ paddingBottom: 28 }}>
    <Pressable onPress={() => { if (__DEV__) setLabTaps(value => value + 1); }}><Text style={s.title}>Settings</Text></Pressable>
    {__DEV__ && labTaps >= 7 && <TransitionLab />}
    <Text style={s.subtitle}>Ticket alerts and notification preferences</Text>
    <View style={s.card}><Text style={s.cardTitle}>Ticket alerts</Text><Text style={s.status}>{pushStatus}</Text><Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} style={s.secondaryButton}><Text style={s.secondaryButtonText}>Open phone notification settings</Text></Pressable></View>
    <Text style={s.heading}>Notification site</Text><View style={s.siteOptions}><Pressable onPress={() => setSiteId('')} style={[s.siteChip, !siteId && s.siteChipActive]}><Text style={[s.chipText, !siteId && s.chipTextActive]}>All sites</Text></Pressable>{sites.map((site) => <Pressable key={site.id} onPress={() => setSiteId(site.id)} style={[s.siteChip, siteId === site.id && s.siteChipActive]}><Text style={[s.chipText, siteId === site.id && s.chipTextActive]}>{site.name}</Text></Pressable>)}</View>
    <View style={s.card}><Text style={s.cardTitle}>Alert types</Text>{events.map(([key, label]) => <Pressable accessibilityRole="switch" accessibilityState={{ checked: pushEvents[key] !== false }} key={key} onPress={() => setPushEvents((current) => ({ ...current, [key]: current[key] === false }))} style={s.eventRow}><Text style={s.eventText}>{label}</Text><View style={[s.switchTrack, pushEvents[key] !== false && s.switchOn]}><View style={s.switchThumb} /></View></Pressable>)}</View>
    <View style={s.card}><Text style={s.cardTitle}>Quiet hours</Text><Text style={s.subtitle}>Alerts can be paused during this time.</Text><View style={s.timeRow}><View style={s.timeField}><Text style={s.fieldLabel}>Start</Text><TextInput style={s.input} placeholder="22:00" placeholderTextColor={colors.muted} value={quietStart} onChangeText={setQuietStart} /></View><View style={s.timeField}><Text style={s.fieldLabel}>End</Text><TextInput style={s.input} placeholder="07:00" placeholderTextColor={colors.muted} value={quietEnd} onChangeText={setQuietEnd} /></View></View><Text style={s.fieldLabel}>Time zone</Text><TextInput style={s.input} value={zone} onChangeText={setZone} autoCapitalize="none" /></View>
    {error ? <Text style={s.error}>{error}</Text> : null}
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => void save()} style={[s.saveButton, busy && { opacity: 0.5 }]}><Text style={s.saveText}>{busy ? 'Saving…' : 'Save settings'}</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={onSignOut} style={s.signOut}><Text style={s.signOutText}>Sign out</Text></Pressable>
  </ScrollView>;
}

const s = {
  scroll: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 15 },
  title: { color: colors.text, fontSize: 23, fontWeight: '800' as const, marginTop: 16 }, subtitle: { color: colors.muted, fontSize: 12, marginTop: 5, lineHeight: 18 },
  card: { backgroundColor: colors.panel, borderRadius: 12, padding: 15, marginTop: 17 }, cardTitle: { color: colors.text, fontSize: 15, fontWeight: '800' as const }, status: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 8 },
  secondaryButton: { marginTop: 14, borderRadius: 9, padding: 12, backgroundColor: colors.line, alignItems: 'center' as const }, secondaryButtonText: { color: colors.text, fontWeight: '700' as const, fontSize: 12 },
  heading: { color: colors.muted, fontSize: 12, fontWeight: '700' as const, marginTop: 22, marginBottom: 8 }, siteOptions: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 7 }, siteChip: { backgroundColor: colors.panel, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8 }, siteChipActive: { backgroundColor: colors.yellow }, chipText: { color: colors.text, fontSize: 12, fontWeight: '700' as const }, chipTextActive: { color: colors.background },
  eventRow: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, alignItems: 'center' as const, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line }, eventText: { color: colors.text, fontSize: 13 }, switchTrack: { width: 37, height: 21, borderRadius: 11, backgroundColor: colors.line, padding: 3, alignItems: 'flex-start' as const }, switchOn: { backgroundColor: colors.yellow, alignItems: 'flex-end' as const }, switchThumb: { width: 15, height: 15, borderRadius: 8, backgroundColor: colors.text },
  timeRow: { flexDirection: 'row' as const, gap: 9, marginTop: 10 }, timeField: { flex: 1 }, fieldLabel: { color: colors.muted, fontSize: 12, marginTop: 12, marginBottom: 6 }, input: { backgroundColor: colors.background, color: colors.text, borderRadius: 9, padding: 11, borderWidth: 1, borderColor: colors.line },
  error: { color: '#ff8f98', marginTop: 15 }, saveButton: { backgroundColor: colors.yellow, borderRadius: 9, padding: 14, alignItems: 'center' as const, marginTop: 17 }, saveText: { color: colors.background, fontWeight: '800' as const }, signOut: { borderColor: colors.line, borderWidth: 1, borderRadius: 9, padding: 13, alignItems: 'center' as const, marginTop: 12 }, signOutText: { color: colors.text, fontWeight: '700' as const },
};
