import React from 'react';
import { machineLabel } from '@maintenance/api-client';
import { API_URL } from '../src/config/api';
import { AccessibilityInfo, ActivityIndicator, Image, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { cancelAnimation, interpolate, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

export type IncomingAlertTicket = {
  id: string; ticketNo: string; priority?: string; description: string; createdAt: string; acceptDeadlineAt: string;
  site: { name: string }; asset: { name: string; machineCode: string | null }; attachments?: { id: string }[];
};

const priorityColors: Record<string, [string, string]> = {
  LOW: ['#38BDF8', '#082F49'], MEDIUM: ['#9CA3AF', '#111827'], HIGH: ['#FBBF24', '#111827'], CRITICAL: ['#F87171', '#450A0A'],
};


export function TechnicianTicketPopup({ ticket, token, serverNow, busy, closing = false, error, onAccept, onDetails, onDismiss }: {
  ticket: IncomingAlertTicket | null; token: string; serverNow: number; busy: boolean; closing?: boolean; error: string;
  onAccept: () => void; onDetails: () => void; onDismiss: () => void;
}) {
  const insets = useSafeAreaInsets();
  const entrance = useSharedValue(0);
  const pulse = useSharedValue(0);
  const [reduceMotion, setReduceMotion] = React.useState(false);
  const [now, setNow] = React.useState(serverNow);
  const soundedTicket = React.useRef('');
  const warnedDeadline = React.useRef('');
  React.useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion); }, []);
  React.useEffect(() => {
    if (!ticket) return;
    const offset = serverNow - Date.now();
    setNow(Date.now() + offset);
    const timer = setInterval(() => setNow(Date.now() + offset), 1000);
    entrance.value = reduceMotion ? 1 : withTiming(1, { duration: 250 });
    pulse.value = reduceMotion ? 0 : withRepeat(withTiming(1, { duration: 1600 }), -1, false);
    if (soundedTicket.current !== `${ticket.id}:${ticket.acceptDeadlineAt}`) {
      soundedTicket.current = `${ticket.id}:${ticket.acceptDeadlineAt}`;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
      void AccessibilityInfo.announceForAccessibility(`New breakdown. ${machineLabel(ticket.asset)}. Accept this ticket.`);
    }
    return () => { clearInterval(timer); cancelAnimation(pulse); };
  }, [ticket?.id, ticket?.acceptDeadlineAt, reduceMotion]);
  React.useEffect(() => { if (ticket) setNow(serverNow); }, [serverNow]);
  React.useEffect(() => {
    if (!ticket || reduceMotion) return;
    const seconds = Math.ceil((Date.parse(ticket.acceptDeadlineAt) - now) / 1000);
    const key = `${ticket.id}:${ticket.acceptDeadlineAt}`;
    if (seconds > 0 && seconds <= 10 && warnedDeadline.current !== key) {
      warnedDeadline.current = key;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
    }
  }, [ticket?.id, ticket?.acceptDeadlineAt, now, reduceMotion]);
  React.useEffect(() => { if (closing) entrance.value = withTiming(0, { duration: 150 }); }, [closing, entrance]);
  const cardStyle = useAnimatedStyle(() => ({ opacity: entrance.value, transform: [{ translateY: interpolate(entrance.value, [0, 1], [60, 0]) }] }));
  const pulseStyle = useAnimatedStyle(() => ({ opacity: interpolate(pulse.value, [0, 1], [0.5, 0]), transform: [{ scale: interpolate(pulse.value, [0, 1], [1, 1.5]) }] }));
  if (!ticket) return null;
  const remaining = Math.max(0, Math.ceil((Date.parse(ticket.acceptDeadlineAt) - now) / 1000));
  const total = Math.max(1, Math.min(60, (Date.parse(ticket.acceptDeadlineAt) - Date.parse(ticket.createdAt)) / 1000));
  const urgent = remaining <= 10;
  const color = urgent ? '#F87171' : '#FBBF24';
  const [chipBackground, chipText] = priorityColors[ticket.priority ?? 'MEDIUM'] ?? priorityColors.MEDIUM!;
  const label = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  const photo = ticket.attachments?.find((item) => item.id);
  return <Modal visible transparent statusBarTranslucent animationType="none" onRequestClose={() => undefined}>
    <View style={{ flex: 1, backgroundColor: 'rgba(5,10,20,0.6)', justifyContent: 'flex-end' }}>
      <Animated.View style={[{ marginHorizontal: 14, marginBottom: 20 + insets.bottom, maxHeight: '90%', backgroundColor: '#1F2937', borderRadius: 26, overflow: 'hidden', elevation: 16 }, cardStyle]}>
        <View style={{ height: 6, backgroundColor: '#374151' }}><View style={{ height: 6, width: `${Math.min(100, remaining / total * 100)}%`, backgroundColor: color }} /></View>
        <ScrollView contentContainerStyle={{ padding: 22, gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#FBBF24' }} /><Text style={{ color: '#FBBF24', fontWeight: '800', fontSize: 13 }}>NEW BREAKDOWN</Text></View><Text style={{ color: chipText, backgroundColor: chipBackground, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 5, fontSize: 12, fontWeight: '800' }}>{ticket.priority ?? 'MEDIUM'}</Text></View>
          <View style={{ alignItems: 'center', gap: 14 }}><View style={{ width: 120, height: 120, justifyContent: 'center', alignItems: 'center' }}><Animated.View style={[{ position: 'absolute', width: 120, height: 120, borderRadius: 60, borderWidth: 3, borderColor: color }, pulseStyle]} /><View style={{ width: 120, height: 120, borderRadius: 60, borderWidth: 8, borderColor: color, alignItems: 'center', justifyContent: 'center' }}><Text numberOfLines={1} adjustsFontSizeToFit style={{ color, fontSize: 28, fontWeight: '800', textAlign: 'center', width: 100 }}>{label}</Text><Text style={{ color: '#9CA3AF', fontSize: 12 }}>{remaining === 0 ? 'overdue' : 'to accept'}</Text></View></View><View style={{ alignSelf: 'stretch', minWidth: 0 }}><Text style={{ color: '#F9FAFB', fontSize: 21, lineHeight: 26, fontWeight: '800', textAlign: 'center' }}>{machineLabel(ticket.asset)}</Text><Text style={{ color: '#9CA3AF', marginTop: 6, fontSize: 13, textAlign: 'center' }}>{ticket.site.name} · {ticket.ticketNo}</Text></View></View>
          <View style={{ flexDirection: 'row', gap: 12, padding: 12, borderRadius: 14, backgroundColor: '#111827', alignItems: 'center' }}>{photo ? <Image source={{ uri: `${API_URL}/tickets/${ticket.id}/photo/${photo.id}`, headers: { authorization: `Bearer ${token}` } }} style={{ width: 64, height: 64, borderRadius: 10 }} /> : <View style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: '#374151', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#D1D5DB' }}>Photo</Text></View>}<Text numberOfLines={3} style={{ color: '#E5E7EB', flex: 1, fontSize: 14, lineHeight: 20 }}>{ticket.description}</Text></View>
          {!!error && <Text accessibilityRole="alert" style={{ color: '#FCA5A5' }}>{error}</Text>}
          <Pressable accessibilityRole="button" disabled={busy} onPress={onAccept} style={{ height: 60, borderRadius: 16, backgroundColor: '#22C55E', alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>{busy ? <ActivityIndicator color="#052E16" /> : <Text style={{ color: '#052E16', fontSize: 18, fontWeight: '800' }}>Accept ticket</Text>}</Pressable>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Pressable accessibilityRole="button" onPress={onDetails} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ color: '#D1D5DB', fontSize: 15, fontWeight: '600' }}>View details</Text></Pressable><Pressable accessibilityRole="button" onPress={onDismiss} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ color: '#9CA3AF', fontSize: 13 }}>Can't take this one</Text></Pressable></View>
          <Text style={{ color: '#9CA3AF', textAlign: 'center', fontSize: 12 }}>All {ticket.site.name} technicians are notified. First to accept gets it.</Text>
        </ScrollView>
      </Animated.View>
    </View>
  </Modal>;
}
