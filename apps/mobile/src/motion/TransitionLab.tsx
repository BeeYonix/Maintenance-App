import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { ScreenTransition } from './ScreenTransition';
import type { TransitionPreset } from './transitions';

const names: TransitionPreset[] = ['forwardSlide', 'modalSheet', 'fadeThrough', 'crossFade', 'none'];

export function TransitionLab() {
  const [preset, setPreset] = React.useState<TransitionPreset>('forwardSlide');
  const [page, setPage] = React.useState(0);
  const [reduced, setReduced] = React.useState(false);
  const [speed, setSpeed] = React.useState(1);
  return <View style={{ padding: 16, backgroundColor: '#202B3D', borderRadius: 16, gap: 10, minHeight: 300 }}>
    <Text style={{ color: '#F9FAFB', fontWeight: '800', fontSize: 18 }}>Transition lab</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{names.map(name => <Pressable key={name} onPress={() => setPreset(name)} style={{ backgroundColor: name === preset ? '#FFC328' : '#374151', padding: 8, borderRadius: 8 }}><Text style={{ color: name === preset ? '#111827' : '#F9FAFB' }}>{name}</Text></Pressable>)}</View>
    <Pressable onPress={() => setReduced(value => !value)}><Text style={{ color: '#F9FAFB' }}>Reduced motion: {reduced ? 'on' : 'off'}</Text></Pressable>
    <Pressable onPress={() => setSpeed(value => value === 5 ? 1 : value + 1)}><Text style={{ color: '#F9FAFB' }}>Speed: {speed}× (tap to change)</Text></Pressable>
    <View style={{ height: 100, overflow: 'hidden', backgroundColor: '#111827' }}><ScreenTransition key={`${preset}:${page}:${reduced}:${speed}`} preset={preset} forceReduced={reduced} speed={speed}><View style={{ flex: 1, backgroundColor: '#374151', padding: 15, justifyContent: 'center' }}><Text style={{ color: '#F9FAFB', fontSize: 20 }}>Demo screen {page % 2 + 1}</Text></View></ScreenTransition></View>
    <Pressable onPress={() => setPage(value => value + 1)} style={{ backgroundColor: '#FFC328', padding: 12, borderRadius: 10 }}><Text style={{ color: '#111827', fontWeight: '800' }}>Run transition</Text></Pressable>
  </View>;
}
