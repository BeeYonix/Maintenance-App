import React from 'react';
import { Animated, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { duration, ease } from './tokens';
import { useReducedMotionPreset } from './useReducedMotionPreset';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function MotionPressable({ style, onPressIn, onPressOut, ...props }: PressableProps) {
  const reduced = useReducedMotionPreset();
  const scale = React.useRef(new Animated.Value(1)).current;
  const press = (toValue: number, ms: number) => {
    if (reduced) return;
    Animated.timing(scale, { toValue, duration: ms, easing: ease.standard, useNativeDriver: true }).start();
  };
  return <AnimatedPressable {...props} onPressIn={event => { press(0.97, 100); onPressIn?.(event); }} onPressOut={event => { press(1, duration.fast); onPressOut?.(event); }} style={[style as StyleProp<ViewStyle>, { transform: [{ scale }] }]} />;
}
