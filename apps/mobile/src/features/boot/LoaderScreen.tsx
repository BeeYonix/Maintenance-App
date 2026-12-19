import React from 'react';
import { AccessibilityInfo, Pressable, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as SplashScreen from 'expo-splash-screen';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BreakdownBuddyLogo } from '../../components/brand/BreakdownBuddyLogo';
import { useFonts, Fredoka_600SemiBold } from '@expo-google-fonts/fredoka';

export function LoaderScreen({ error = false, onRetry, hideNativeSplash = false }: { error?: boolean; onRetry?: () => void; hideNativeSplash?: boolean }) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [fontLoaded] = useFonts({ Fredoka_600SemiBold });
  const motion = useSharedValue(0);
  React.useEffect(() => {
    void AccessibilityInfo.announceForAccessibility(error ? 'Taking longer than usual. Try again available.' : 'Loading');
  }, [error]);
  React.useEffect(() => {
    if (reduceMotion || error) { motion.value = 0; return; }
    motion.value = withRepeat(withSequence(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.ease) }), withTiming(0, { duration: 1200, easing: Easing.inOut(Easing.ease) })), -1, false);
  }, [reduceMotion, error, motion]);
  const logoStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + motion.value * .06 }] }));
  const barStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -70 + motion.value * 180 }] }));
  return <View onLayout={hideNativeSplash ? () => { void SplashScreen.hideAsync(); } : undefined} style={{ flex: 1, backgroundColor: '#0A0E18' }}>
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 80 }}>
      <Animated.View style={logoStyle}><BreakdownBuddyLogo size={104} /></Animated.View>
      <Text style={{ color: '#E5E7EB', fontSize: 28, fontFamily: fontLoaded ? 'Fredoka_600SemiBold' : undefined, fontWeight: fontLoaded ? undefined : '700', marginTop: 20, textAlign: 'center' }}><Text style={{ color: '#FBBF24' }}>B</Text>reakdown <Text style={{ color: '#FBBF24' }}>B</Text>uddy</Text>
      <Text style={{ color: '#9CA3AF', fontSize: 15, fontWeight: '600', marginTop: 6 }}>Keep every machine running</Text>
      {error ? <View style={{ marginTop: 30, alignItems: 'center', gap: 12 }}><Text accessibilityLiveRegion="polite" style={{ color: '#F9FAFB', fontSize: 16, fontWeight: '700' }}>Taking longer than usual</Text><Text style={{ color: '#9CA3AF', fontSize: 14 }}>Check your connection and try again.</Text><Pressable accessibilityRole="button" onPress={onRetry} style={{ width: 220, height: 56, borderRadius: 14, backgroundColor: '#FBBF24', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#111827', fontSize: 17, fontWeight: '800' }}>Try again</Text></Pressable></View> : <View style={{ alignItems: 'center', marginTop: 28, gap: 12 }}><View style={{ width: 180, height: 6, borderRadius: 3, backgroundColor: '#374151', overflow: 'hidden' }}><Animated.View style={[{ width: 70, height: 6, backgroundColor: '#FBBF24' }, barStyle]} /></View><Text accessibilityLiveRegion="polite" style={{ color: '#D1D5DB', fontSize: 13, fontWeight: '700', letterSpacing: .4 }}>Loading your workspace</Text></View>}
    </View>
    <Text style={{ position: 'absolute', bottom: 34 + insets.bottom, alignSelf: 'center', color: '#9CA3AF', fontSize: 12, fontWeight: '600' }}>Version {Constants.expoConfig?.version ?? '0.1.1'}</Text>
  </View>;
}
