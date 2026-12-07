import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthBackground } from './AuthBackground';

export function AuthScreenLayout({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={{ flex: 1, backgroundColor: '#0B1220' }}>
    <AuthBackground />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: 56 + insets.top, paddingBottom: 140 + insets.bottom }}>
        <View style={{ gap: 18 }}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  </View>;
}
