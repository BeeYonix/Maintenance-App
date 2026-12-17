import React from 'react';
import { Animated, useWindowDimensions } from 'react-native';
import { background } from './tokens';
import { transitions, type TransitionPreset } from './transitions';
import { useReducedMotionPreset } from './useReducedMotionPreset';

export function ScreenTransition({ children, preset, direction = 'forward', skip = false, exiting = false, forceReduced = false, speed = 1 }: { children: React.ReactNode; preset: TransitionPreset; direction?: 'forward' | 'back'; skip?: boolean; exiting?: boolean; forceReduced?: boolean; speed?: number }) {
  const systemReduced = useReducedMotionPreset();
  const reduced = systemReduced || forceReduced;
  const { width, height } = useWindowDimensions();
  const progress = React.useRef(new Animated.Value(skip || preset === 'none' ? 1 : 0)).current;
  React.useEffect(() => {
    if (skip || preset === 'none') { progress.setValue(1); return; }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: (reduced ? 120 : transitions[preset].enter) * speed,
      easing: transitions[preset].easing,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, preset, reduced, skip]);
  React.useEffect(() => {
    if (!exiting) return;
    const animation = Animated.timing(progress, { toValue: 0, duration: (reduced ? 120 : transitions[preset].exit) * speed, easing: transitions[preset].easing, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [exiting, preset, progress, reduced, speed]);
  const distance = preset === 'modalSheet' ? height : preset === 'forwardSlide' ? Math.min(width, 420) : 0;
  const offset = direction === 'back' ? -distance : distance;
  const translate = progress.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : preset === 'crossFade' ? 8 : offset, 0] });
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [reduced || preset !== 'fadeThrough' ? 1 : 0.96, 1] });
  return <Animated.View style={{ flex: 1, backgroundColor: background, opacity: progress, transform: [{ translateX: preset === 'forwardSlide' ? translate : 0 }, { translateY: preset !== 'forwardSlide' ? translate : 0 }, { scale }] }}>{children}</Animated.View>;
}
