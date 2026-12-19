import React from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, { Easing, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useFonts, Fredoka_600SemiBold } from '@expo-google-fonts/fredoka';
import * as SplashScreen from 'expo-splash-screen';
import { LogoLayer } from '../../components/brand/BreakdownBuddyLogo';

const YELLOW = '#FBBF24';
const BACKGROUND = '#0A0E18';
function clamp(value: number) {
  'worklet';
  return Math.max(0, Math.min(1, value));
}
function phase(time: number, start: number, duration: number) {
  'worklet';
  return clamp((time - start) / duration);
}
const entrance = Easing.bezier(.2, .8, .2, 1).factory();
const overshoot = Easing.bezier(.3, 1.4, .5, 1).factory();
const gravity = Easing.bezier(.5, 0, .75, .6).factory();

export function IntroSplash({ children, onFinish }: { children: React.ReactNode; onFinish: () => void }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [fontLoaded] = useFonts({ Fredoka_600SemiBold });
  const time = useSharedValue(0);
  const finishRef = React.useRef(onFinish);
  finishRef.current = onFinish;
  const finish = React.useCallback(() => finishRef.current(), []);
  const logoSize = Math.min(width * .54, 340);
  const gap = width * .08;
  const fontSize = Math.min(width * .085, 44);
  const distance = logoSize * 70 / 128;
  const fallDistance = logoSize * 95 / 128;
  const groupHeight = logoSize + gap + fontSize * 1.3;

  React.useEffect(() => {
    time.value = withTiming(reduceMotion ? 1050 : 4350, { duration: reduceMotion ? 1050 : 4350, easing: Easing.linear }, (finished) => {
      if (finished) runOnJS(finish)();
    });
  }, [finish, reduceMotion, time]);

  const appStyle = useAnimatedStyle(() => {
    const enter = reduceMotion ? phase(time.value, 800, 250) : phase(time.value, 3900, 500);
    return { flex: 1, opacity: enter, transform: [{ scale: reduceMotion ? 1 : 1.05 - .05 * entrance(enter) }] };
  });
  const overlayStyle = useAnimatedStyle(() => ({ opacity: 1 - (reduceMotion ? phase(time.value, 800, 250) : phase(time.value, 3900, 450)) }));
  const tileStyle = useAnimatedStyle(() => {
    const p = reduceMotion ? 1 : entrance(phase(time.value, 0, 550));
    return { opacity: p, transform: [{ scale: .7 + .3 * p }] };
  });
  const toolAStyle = useAnimatedStyle(() => {
    const p = reduceMotion ? 1 : overshoot(phase(time.value, 300, 750));
    const visible = reduceMotion ? 1 : phase(time.value, 300, 225);
    return { opacity: visible, transform: [{ translateX: -distance * (1 - p) }, { translateY: -distance * (1 - p) }, { rotate: `${-120 * (1 - p)}deg` }] };
  });
  const toolBStyle = useAnimatedStyle(() => {
    const p = reduceMotion ? 1 : overshoot(phase(time.value, 450, 750));
    const visible = reduceMotion ? 1 : phase(time.value, 450, 225);
    return { opacity: visible, transform: [{ translateX: distance * (1 - p) }, { translateY: -distance * (1 - p) }, { rotate: `${120 * (1 - p)}deg` }] };
  });
  const hatStyle = useAnimatedStyle(() => {
    const p = reduceMotion ? 1 : phase(time.value, 1050, 800);
    const fall = gravity(clamp(p / .62));
    const scaleX = p < .62 ? 1 : p < .76 ? 1 + .07 * phase(p, .62, .14) : p < .9 ? 1.07 - .09 * phase(p, .76, .14) : .98 + .02 * phase(p, .9, .1);
    const scaleY = p < .62 ? 1 : p < .76 ? 1 - .1 * phase(p, .62, .14) : p < .9 ? .9 + .13 * phase(p, .76, .14) : 1.03 - .03 * phase(p, .9, .1);
    return { opacity: reduceMotion ? 1 : phase(p, 0, .12), transform: [{ translateY: -fallDistance * (1 - fall) }, { rotate: `${-8 * (1 - fall)}deg` }, { scaleX }, { scaleY }] };
  });
  const ringStyle = useAnimatedStyle(() => {
    const p = phase(time.value, 1750, 900);
    return { opacity: reduceMotion ? 0 : .7 * (1 - Easing.out(Easing.ease)(p)), transform: [{ scale: 1 + .45 * p }] };
  });
  const glowStyle = useAnimatedStyle(() => {
    const p = phase(time.value, 1700, 1600);
    return { opacity: reduceMotion ? .55 : p < .35 ? p / .35 : 1 - .45 * phase(p, .35, .65) };
  });
  const settleStyle = useAnimatedStyle(() => {
    const p = phase(time.value, 1750, 600);
    return { transform: [{ scale: reduceMotion ? 1 : p < .4 ? 1 + .04 * phase(p, 0, .4) : 1.04 - .04 * phase(p, .4, .6) }] };
  });
  const shineStyle = useAnimatedStyle(() => {
    const p = Easing.inOut(Easing.ease)(phase(time.value, 2000, 800));
    return { opacity: reduceMotion ? 0 : Number(time.value >= 2000 && time.value <= 2800), transform: [{ translateX: (p * 300 - 150) * logoSize / 128 }, { skewX: '-20deg' }] };
  });
  const nameStyle = useAnimatedStyle(() => {
    const p = reduceMotion ? 1 : entrance(phase(time.value, 2200, 900));
    return { opacity: p, letterSpacing: fontSize * (.2 - .19 * p) };
  });

  const layer = { position: 'absolute' as const, width: logoSize, height: logoSize, top: 0, left: 0 };
  return <View style={{ flex: 1, backgroundColor: BACKGROUND }}>
    <Animated.View style={appStyle}>{children}</Animated.View>
    <Animated.View accessibilityLabel="Breakdown Buddy" accessible importantForAccessibility="yes" pointerEvents="auto" onLayout={() => { void SplashScreen.hideAsync(); }} style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: BACKGROUND, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top, paddingBottom: insets.bottom }, overlayStyle]}>
      <View style={{ width: logoSize, height: groupHeight, transform: [{ translateY: -Math.min(width * .05, 24) }] }}>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: logoSize * 2.2, height: logoSize * 2.2, left: -logoSize * .6, top: -logoSize * .6 }, glowStyle]}><Svg width="100%" height="100%"><Defs><RadialGradient id="introGlow"><Stop offset="0" stopColor={YELLOW} stopOpacity=".2" /><Stop offset="1" stopColor={YELLOW} stopOpacity="0" /></RadialGradient></Defs><Rect width="100%" height="100%" fill="url(#introGlow)" /></Svg></Animated.View>
        <Animated.View style={[{ width: logoSize, height: logoSize }, settleStyle]}>
          <Animated.View style={[layer, tileStyle]}><LogoLayer part="tile" size={logoSize} /></Animated.View>
          <Animated.View style={[layer, toolAStyle]}><LogoLayer part="toolA" size={logoSize} /></Animated.View>
          <Animated.View style={[layer, toolBStyle]}><LogoLayer part="toolB" size={logoSize} /></Animated.View>
          <Animated.View style={[layer, hatStyle]}><LogoLayer part="hat" size={logoSize} /></Animated.View>
          <Animated.View pointerEvents="none" style={[layer, { overflow: 'hidden', borderRadius: logoSize * 30 / 128 }]}><Animated.View style={[{ width: logoSize * 50 / 128, height: logoSize * 150 / 128, top: -logoSize * 11 / 128, left: logoSize * 39 / 128 }, shineStyle]}><Svg width="100%" height="100%"><Defs><LinearGradient id="introShine" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#fff" stopOpacity="0" /><Stop offset=".5" stopColor="#fff" stopOpacity=".35" /><Stop offset="1" stopColor="#fff" stopOpacity="0" /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#introShine)" /></Svg></Animated.View></Animated.View>
        </Animated.View>
        <Animated.View pointerEvents="none" style={[layer, { borderWidth: 2, borderColor: YELLOW, borderRadius: logoSize * .235 }, ringStyle]} />
        <Animated.Text numberOfLines={1} adjustsFontSizeToFit style={[{ marginTop: gap, alignSelf: 'center', color: '#E5E7EB', fontSize, fontFamily: fontLoaded ? 'Fredoka_600SemiBold' : undefined, fontWeight: fontLoaded ? undefined : '700' }, nameStyle]}><Text style={{ color: YELLOW }}>B</Text>reakdown <Text style={{ color: YELLOW }}>B</Text>uddy</Animated.Text>
      </View>
    </Animated.View>
  </View>;
}
