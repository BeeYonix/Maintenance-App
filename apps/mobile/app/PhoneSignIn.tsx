import React from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { apiRequest } from '@maintenance/api-client';

type Membership = { membershipId: string; organizationId: string; organizationName: string; role: string };
type LoginResponse = { selectionToken: string; organizations: Membership[] };

export function PhoneSignIn({ apiUrl, onSelection, onEmail }: { apiUrl: string; onSelection: (value: LoginResponse) => Promise<void>; onEmail: () => void }) {
  const [phone, setPhone] = React.useState('+91');
  const [code, setCode] = React.useState('');
  const [stage, setStage] = React.useState<'phone' | 'code'>('phone');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [seconds, setSeconds] = React.useState(0);
  React.useEffect(() => { if (seconds < 1) return; const timer = setTimeout(() => setSeconds(seconds - 1), 1000); return () => clearTimeout(timer); }, [seconds]);
  const normalized = phone.replace(/[\s().-]/g, '');

  async function send() {
    setError('');
    if (!/^\+[1-9]\d{6,14}$/.test(normalized)) { setError('Enter your number with country code, for example +919876543210.'); return; }
    setBusy(true);
    try { await apiRequest('/auth/phone-code', { method: 'POST', body: JSON.stringify({ phone: normalized }) }, apiUrl); setStage('code'); setSeconds(60); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not send a code'); }
    finally { setBusy(false); }
  }
  async function verify() {
    setError(''); setBusy(true);
    try { const result = await apiRequest<LoginResponse>('/auth/phone-verify', { method: 'POST', body: JSON.stringify({ phone: normalized, code }) }, apiUrl); await onSelection(result); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not verify the code'); }
    finally { setBusy(false); }
  }

  return <View style={{ backgroundColor: '#202b3b', borderRadius: 22, padding: 22, gap: 16, borderWidth: 1, borderColor: '#364256' }}><Text style={{ color: '#ffbf24', fontSize: 12, fontWeight: '800', letterSpacing: 2 }}>{stage === 'phone' ? 'TEAM SIGN IN' : 'VERIFY NUMBER'}</Text><Text style={{ color: '#fff', fontSize: 29, fontWeight: '900' }}>{stage === 'phone' ? 'Your phone, your team' : 'Enter your code'}</Text><Text style={{ color: '#b5c2d2', fontSize: 15, lineHeight: 22 }}>{stage === 'phone' ? 'Use the WhatsApp number your factory head invited.' : `We sent a six-digit WhatsApp code to ${normalized}.`}</Text><View><Text style={{ color: '#e7ecf2', fontSize: 14, fontWeight: '700', marginBottom: 8 }}>{stage === 'phone' ? 'WhatsApp number' : 'Verification code'}</Text><TextInput accessibilityLabel={stage === 'phone' ? 'WhatsApp number' : 'Six-digit verification code'} style={{ minHeight: 55, borderColor: '#536176', borderWidth: 1, borderRadius: 11, paddingHorizontal: 15, color: '#fff', fontSize: 18, letterSpacing: stage === 'code' ? 6 : 0, backgroundColor: '#101827' }} keyboardType={stage === 'phone' ? 'phone-pad' : 'number-pad'} autoComplete={stage === 'phone' ? 'tel' : 'sms-otp'} value={stage === 'phone' ? phone : code} onChangeText={stage === 'phone' ? setPhone : (value) => setCode(value.replace(/\D/g, '').slice(0, 6))} maxLength={stage === 'code' ? 6 : 20} /></View>{!!error && <Text accessibilityRole="alert" style={{ color: '#ff9da1', backgroundColor: '#4a2029', padding: 12, borderRadius: 9 }}>{error}</Text>}<Pressable disabled={busy || stage === 'code' && code.length !== 6} onPress={() => void (stage === 'phone' ? send() : verify())} style={{ minHeight: 56, backgroundColor: '#ffbf24', borderRadius: 11, alignItems: 'center', justifyContent: 'center', opacity: busy ? .6 : 1 }}>{busy ? <ActivityIndicator color="#101827" /> : <Text style={{ color: '#101827', fontWeight: '900', fontSize: 17 }}>{stage === 'phone' ? 'Send WhatsApp code' : 'Verify and sign in'}</Text>}</Pressable>{stage === 'code' && <Pressable disabled={busy || seconds > 0} onPress={() => void send()}><Text style={{ color: seconds > 0 ? '#9aabc0' : '#ffbf24', textAlign: 'center', fontWeight: '700' }}>{seconds > 0 ? `Resend in ${seconds}s` : 'Resend code'}</Text></Pressable>}<Pressable onPress={stage === 'code' ? () => setStage('phone') : onEmail}><Text style={{ color: '#b5c2d2', textAlign: 'center' }}>{stage === 'code' ? 'Change number' : 'Use email sign-in instead'}</Text></Pressable></View>;
}
