import React from 'react';
import { Animated, View } from 'react-native';
import { useReducedMotionPreset } from './useReducedMotionPreset';

export function Skeleton({ rows = 3 }: { rows?: number }) {
  const reduced = useReducedMotionPreset();
  const pulse = React.useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    if (reduced) { pulse.setValue(0); return; }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 600, useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [pulse, reduced]);
  return <View style={{ gap: 12 }}>{Array.from({ length: rows }, (_, index) => <View key={index} style={{ height: 66, borderRadius: 12, backgroundColor: '#1F2937', overflow: 'hidden' }}><Animated.View style={{ flex: 1, backgroundColor: '#374151', opacity: pulse }} /></View>)}</View>;
}
