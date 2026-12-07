import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

const AMBER = '#FBBF24';

function Gear({ cx, cy, r, opacity, reverse, animate }: { cx: number; cy: number; r: number; opacity: number; reverse?: boolean; animate: boolean }) {
  const stroke = Math.round(r / 4);
  const size = 2 * r + stroke + 4;
  const angle = useSharedValue(0);
  React.useEffect(() => {
    angle.value = animate ? withRepeat(withTiming(reverse ? -360 : 360, { duration: 45000, easing: Easing.linear }), -1, false) : 0;
  }, [animate, reverse, angle]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}deg` }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: cx - size / 2, top: cy - size / 2, width: size, height: size, opacity }, style]}>
    <Svg width={size} height={size} viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}>
      <G fill="none" stroke={AMBER}><Circle r={r} strokeWidth={stroke} strokeDasharray={`${stroke + 1} ${stroke + 1}`} /><Circle r={r - Math.round(r / 5)} strokeWidth={3} /><Circle r={Math.round(r / 3)} strokeWidth={3} /></G>
    </Svg>
  </Animated.View>;
}

export const AuthBackground = React.memo(function AuthBackground() {
  const { width, height } = useWindowDimensions();
  const scale = width / 390;
  const animate = !useReducedMotion();
  const blink = useSharedValue(0.55);
  const beltX = useSharedValue(0);
  React.useEffect(() => {
    blink.value = animate ? withRepeat(withSequence(withTiming(0.15, { duration: 1500 }), withTiming(0.55, { duration: 1500 })), -1, false) : 0.55;
    beltX.value = animate ? withRepeat(withTiming(130 * scale, { duration: 5000, easing: Easing.linear }), -1, false) : 0;
  }, [animate, scale, blink, beltX]);
  const blinkStyle = useAnimatedStyle(() => ({ opacity: blink.value }));
  const beltStyle = useAnimatedStyle(() => ({ transform: [{ translateX: beltX.value }] }));
  const sceneHeight = 108 * scale;
  return <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
    <Svg width={width} height={height} viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="authBg" x1="0%" y1="0%" x2="100%" y2="100%"><Stop offset="0%" stopColor="#0B1220" /><Stop offset="100%" stopColor="#1B2538" /></LinearGradient>
        <RadialGradient id="authGlow" cx="20%" cy="95%" r="70%"><Stop offset="0%" stopColor={AMBER} stopOpacity={0.25} /><Stop offset="100%" stopColor={AMBER} stopOpacity={0} /></RadialGradient>
        <Pattern id="authGrid" width={40} height={40} patternUnits="userSpaceOnUse"><Path d="M40 0H0V40" fill="none" stroke="#9CA3AF" strokeOpacity={0.08} /></Pattern>
      </Defs>
      <Rect width={390} height={844} fill="url(#authBg)" /><Rect width={390} height={844} fill="url(#authGrid)" /><Rect width={390} height={844} fill="url(#authGlow)" />
    </Svg>
    <Gear cx={340 * scale} cy={70} r={70} opacity={0.14} animate={animate} />
    <Gear cx={30 * scale} cy={height * 520 / 844} r={50} opacity={0.1} reverse animate={animate} />
    <View style={{ position: 'absolute', left: 0, bottom: 0, width, height: sceneHeight }}>
      <Svg width={width} height={sceneHeight} viewBox="0 736 390 108"><Path d="M0 844V736H36V696H50V736H96V712L132 696V736L168 720V736L204 704V736H250V690H266V736H320V716L356 700V736H390V844Z" fill="#0B1220" opacity={0.95} /><Rect x={0} y={812} width={390} height={6} fill="#374151" opacity={0.8} /></Svg>
      <Animated.View style={[StyleSheet.absoluteFill, blinkStyle]}><Svg width={width} height={sceneHeight} viewBox="0 736 390 108">{[[20, 752], [108, 750], [214, 748], [262, 748], [332, 752]].map(([x, y]) => <Rect key={x} x={x} y={y} width={8} height={10} fill={AMBER} />)}</Svg></Animated.View>
    </View>
    <View style={{ position: 'absolute', left: 0, bottom: 32 * scale, width, height: 26 * scale, overflow: 'hidden' }}>
      <Animated.View style={[{ position: 'absolute', left: -130 * scale, width: 520 * scale, height: 26 * scale, opacity: 0.8 }, beltStyle]}>
        <Svg width={520 * scale} height={26 * scale} viewBox="-130 0 520 26">{[-130, 0, 130, 260].map((x) => <Rect key={x} x={x} y={0} width={34} height={26} rx={3} fill={AMBER} />)}</Svg>
      </Animated.View>
    </View>
  </View>;
});
