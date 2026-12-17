import React from 'react';
import { Animated, Text } from 'react-native';
import { ease } from './tokens';
import { useReducedMotionPreset } from './useReducedMotionPreset';

export function MotionToast({ message, onDismiss, persistent = false }: { message: string; onDismiss: () => void; persistent?: boolean }) {
  const reduced = useReducedMotionPreset();
  const progress = React.useRef(new Animated.Value(0)).current;
  const dismiss = React.useRef(onDismiss);
  dismiss.current = onDismiss;
  React.useEffect(() => {
    if (!message) return;
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: reduced ? 120 : 200, easing: ease.decelerate, useNativeDriver: true }).start();
    if (persistent) return;
    const timer = setTimeout(() => Animated.timing(progress, { toValue: 0, duration: reduced ? 120 : 150, easing: ease.accelerate, useNativeDriver: true }).start(({ finished }) => { if (finished) dismiss.current(); }), 2500);
    return () => clearTimeout(timer);
  }, [message, persistent, progress, reduced]);
  if (!message) return null;
  return <Animated.View accessibilityRole="alert" style={{ position: 'absolute', zIndex: 20, bottom: 18, left: 20, right: 20, backgroundColor: '#202B3D', borderWidth: 1, borderColor: '#FFC328', borderRadius: 12, padding: 14, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : 16, 0] }) }] }}><Text style={{ color: '#F9FAFB', fontWeight: '700' }}>{message}</Text></Animated.View>;
}
