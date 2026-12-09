import React from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Line, Path, Pattern, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
import Animated, { Easing, runOnJS, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import * as SplashScreen from 'expo-splash-screen';
import { armFrame, clawPath } from './arm';

const ALine = Animated.createAnimatedComponent(Line);
const APath = Animated.createAnimatedComponent(Path);
const ARect = Animated.createAnimatedComponent(Rect);
const AText = Animated.createAnimatedComponent(SvgText);
const ACircle = Animated.createAnimatedComponent(Circle);
const AMBER = '#FBBF24';

export function AppOpenAnimation({ ready, onFinish, onAnimationEnd }: { ready: boolean; onFinish: () => void; onAnimationEnd: () => void }) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const t = useSharedValue(reduceMotion ? 1 : 0);
  const [placed, setPlaced] = React.useState(reduceMotion);
  const [finished, setFinished] = React.useState(false);
  const ended = React.useRef(false);
  const finish = React.useCallback(() => { if (!ended.current) { ended.current = true; setFinished(true); } }, []);
  React.useEffect(() => {
    if (reduceMotion) { const timer = setTimeout(finish, 800); return () => clearTimeout(timer); }
    const placedTimer = setTimeout(() => setPlaced(true), 2610);
    t.value = withTiming(1, { duration: 4500, easing: Easing.linear }, () => runOnJS(finish)());
    return () => clearTimeout(placedTimer);
  }, [reduceMotion, finish, t]);
  React.useEffect(() => { if (finished && ready) onFinish(); }, [finished, ready, onFinish]);
  React.useEffect(() => { if (finished) onAnimationEnd(); }, [finished, onAnimationEnd]);
  const upper = useAnimatedProps(() => { const f = armFrame(t.value); return { x2: f.ex, y2: f.ey }; });
  const fore = useAnimatedProps(() => { const f = armFrame(t.value); return { x1: f.ex, y1: f.ey, x2: f.wx, y2: f.wy }; });
  const elbow = useAnimatedProps(() => { const f = armFrame(t.value); return { cx: f.ex, cy: f.ey }; });
  const wrist = useAnimatedProps(() => { const f = armFrame(t.value); return { cx: f.wx, cy: f.wy }; });
  const palm = useAnimatedProps(() => { const f = armFrame(t.value); return { d: clawPath(f.wx, f.wy, f.a2, [[-6,-18],[8,-18],[8,18],[-6,18]]) }; });
  const fingers = useAnimatedProps(() => { const f = armFrame(t.value); return { d: clawPath(f.wx, f.wy, f.a2, [[8,-18],[30,-18],[30,-12],[14,-12],[14,12],[30,12],[30,18],[8,18]]) }; });
  const block = useAnimatedProps(() => { const f = armFrame(t.value); return { x: f.bx - 36, y: f.by - 36 }; });
  const letter = useAnimatedProps(() => { const f = armFrame(t.value); return { x: f.bx, y: f.by + 15 }; });
  const ring = useAnimatedProps(() => ({ r: t.value >= .57 && t.value <= .68 ? 12 + (t.value - .57) / .11 * 84 : 12, opacity: t.value >= .57 && t.value <= .68 ? Math.sin((t.value - .57) / .11 * Math.PI) * .7 : 0 }));
  const reveal = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, (t.value - .62) / .1)), transform: [{ translateY: 16 * (1 - Math.max(0, Math.min(1, (t.value - .62) / .1))) }] }));
  const splashLogo = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - t.value / .07) }));
  const bar = useAnimatedStyle(() => ({ width: `${finished && ready ? 100 : Math.max(0, Math.min(90, (t.value - .68) / .22 * 90))}%` }));
  const skip = () => { if (placed && !finished) { t.value = withTiming(1, { duration: 150 }, () => runOnJS(finish)()); } };
  return <Pressable onPress={skip} onLayout={() => void SplashScreen.hideAsync()} style={{ flex: 1, backgroundColor: '#0B1220' }}>
    <Svg width={width} height={height} viewBox="0 0 390 844" preserveAspectRatio="xMidYMax slice" accessible={false} importantForAccessibility="no-hide-descendants">
      <Defs><LinearGradient id="bootBg" x1="0%" y1="0%" x2="100%" y2="100%"><Stop offset="0%" stopColor="#0B1220" /><Stop offset="100%" stopColor="#1B2538" /></LinearGradient><RadialGradient id="bootGlow" cx="50%" cy="70%" r="60%"><Stop offset="0%" stopColor={AMBER} stopOpacity="0.25" /><Stop offset="100%" stopColor={AMBER} stopOpacity="0" /></RadialGradient><Pattern id="bootGrid" width={40} height={40} patternUnits="userSpaceOnUse"><Path d="M40 0H0V40" fill="none" stroke="#9CA3AF" strokeOpacity="0.07" /></Pattern></Defs>
      <Rect width={390} height={844} fill="url(#bootBg)" /><Rect width={390} height={844} fill="url(#bootGrid)" /><Rect width={390} height={844} fill="url(#bootGlow)" />
      <G fill="none" stroke={AMBER} opacity="0.12"><Circle cx={340} cy={110} r={70} strokeWidth={17} strokeDasharray="18 18" /><Circle cx={340} cy={110} r={56} strokeWidth={3} /><Circle cx={340} cy={110} r={23} strokeWidth={3} /></G>
      <G fill="none" stroke={AMBER} opacity="0.10"><Circle cx={30} cy={380} r={50} strokeWidth={12} strokeDasharray="13 13" /><Circle cx={30} cy={380} r={40} strokeWidth={3} /><Circle cx={30} cy={380} r={17} strokeWidth={3} /></G>
      <Rect x={0} y={700} width={390} height={144} fill="#0B1220" opacity="0.92" /><Rect x={0} y={688} width={390} height={6} fill="#374151" opacity="0.9" /><Rect x={140} y={596} width={100} height={104} rx={6} fill="#162033" stroke="#374151" strokeWidth={2} /><Rect x={140} y={596} width={100} height={6} fill={AMBER} /><ACircle animatedProps={ring} cx={190} cy={598} fill="none" stroke={AMBER} strokeWidth={3} />
      <Rect x={20} y={688} width={100} height={12} rx={3} fill="#1F2937" stroke={AMBER} strokeWidth={2} /><Rect x={54} y={620} width={32} height={70} rx={4} fill="#1F2937" stroke={AMBER} strokeWidth={2} />
      <ALine x1={70} y1={620} animatedProps={upper} stroke={AMBER} strokeWidth={26} strokeLinecap="round" /><ALine x1={70} y1={620} animatedProps={upper} stroke="#1F2937" strokeWidth={22} strokeLinecap="round" />
      <ALine animatedProps={fore} stroke={AMBER} strokeWidth={26} strokeLinecap="round" /><ALine animatedProps={fore} stroke="#1F2937" strokeWidth={22} strokeLinecap="round" />
      <Circle cx={70} cy={620} r={11} fill={AMBER} /><ACircle animatedProps={elbow} r={9} fill={AMBER} /><ACircle animatedProps={wrist} r={6} fill={AMBER} />
      <APath animatedProps={palm} fill="#1F2937" stroke={AMBER} strokeWidth={2} /><APath animatedProps={fingers} fill={AMBER} />
      <ARect animatedProps={block} width={72} height={72} rx={20} fill={AMBER} /><AText animatedProps={letter} textAnchor="middle" fontSize={44} fontWeight="900" fill="#111827">M</AText>
    </Svg>
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: '50%', left: '50%', marginTop: -52, marginLeft: -52, width: 104, height: 104, borderRadius: 28, backgroundColor: AMBER, alignItems: 'center', justifyContent: 'center' }, splashLogo]}><Text style={{ color: '#111827', fontSize: 58, fontWeight: '900' }}>M</Text></Animated.View>
    <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 110, alignItems: 'center', gap: 14 }, reveal]}><Text style={{ color: '#F9FAFB', fontSize: 30, fontWeight: '800' }}>Maintenance Platform</Text><Text style={{ color: '#9CA3AF', fontSize: 15, fontWeight: '600' }}>Keep every machine running</Text><View style={{ width: 180, height: 6, borderRadius: 3, marginTop: 12, backgroundColor: '#374151', overflow: 'hidden' }}><Animated.View style={[{ height: 6, backgroundColor: AMBER }, bar]} /></View>{finished && !ready && <Text style={{ color: '#D1D5DB', fontSize: 13 }}>Loading your workspace</Text>}</Animated.View>
  </Pressable>;
}
