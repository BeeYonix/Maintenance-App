import React from 'react';
import { Text, View } from 'react-native';
import { useFonts, Fredoka_600SemiBold } from '@expo-google-fonts/fredoka';
import { BreakdownBuddyLogo } from './BreakdownBuddyLogo';

export function BrandLockup({ subtitle, compact = false }: { subtitle?: string; compact?: boolean }) {
  const [loaded] = useFonts({ Fredoka_600SemiBold });
  return <View accessibilityLabel={subtitle ? `Breakdown Buddy, ${subtitle}` : 'Breakdown Buddy'} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 7 : 10, minWidth: 0 }}>
    <BreakdownBuddyLogo size={compact ? 25 : 38} />
    <View style={{ minWidth: 0 }}>
      <Text numberOfLines={1} style={{ color: '#E5E7EB', fontSize: compact ? 14 : 21, fontFamily: loaded ? 'Fredoka_600SemiBold' : undefined, fontWeight: loaded ? undefined : '700' }}><Text style={{ color: '#FBBF24' }}>B</Text>reakdown <Text style={{ color: '#FBBF24' }}>B</Text>uddy</Text>
      {!!subtitle && <Text numberOfLines={1} style={{ color: '#9CA3AF', fontSize: 11 }}>{subtitle}</Text>}
    </View>
  </View>;
}
