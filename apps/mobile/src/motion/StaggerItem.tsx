import React from 'react';
import { Animated } from 'react-native';
import { duration, ease } from './tokens';
import { useReducedMotionPreset } from './useReducedMotionPreset';

export function StaggerItem({ children, index }: { children: React.ReactNode; index: number }) {
  const reduced = useReducedMotionPreset();
  const progress = React.useRef(new Animated.Value(reduced || index >= 6 ? 1 : 0)).current;
  React.useEffect(() => {
    if (reduced || index >= 6) { progress.setValue(1); return; }
    const animation = Animated.timing(progress, { toValue: 1, duration: duration.base, delay: index * 40, easing: ease.decelerate, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [index, progress, reduced]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });
  return <Animated.View style={{ opacity: progress, transform: [{ translateY }] }}>{children}</Animated.View>;
}
