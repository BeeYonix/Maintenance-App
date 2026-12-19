import React from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

export type LogoPart = 'tile' | 'toolA' | 'toolB' | 'hat';

export function LogoLayer({ part, size }: { part: LogoPart; size: number }) {
  return <Svg width={size} height={size} viewBox="0 0 128 128" accessible={false}>
    {part === 'tile' && <Rect width="128" height="128" rx="30" fill="#111827" />}
    {part === 'toolA' && <G rotation={45} origin="64, 64"><Rect x="58" y="22" width="12" height="84" rx="6" fill="#9CA3AF" /><Circle cx="64" cy="26" r="13" fill="#9CA3AF" /><Rect x="60" y="10" width="8" height="16" fill="#111827" /></G>}
    {part === 'toolB' && <G rotation={-45} origin="64, 64"><Rect x="58" y="22" width="12" height="84" rx="6" fill="#9CA3AF" /><Rect x="61" y="14" width="6" height="12" rx="2" fill="#9CA3AF" /></G>}
    {part === 'hat' && <><Path d="M34 78C34 54 48 42 64 42C80 42 94 54 94 78Z" fill="#FBBF24" stroke="#111827" strokeWidth="3" /><Rect x="28" y="76" width="72" height="11" rx="5.5" fill="#FBBF24" stroke="#111827" strokeWidth="3" /><Rect x="60" y="42" width="8" height="22" rx="2" fill="#111827" /></>}
  </Svg>;
}

export function BreakdownBuddyLogo({ size }: { size: number }) {
  return <Svg width={size} height={size} viewBox="0 0 128 128" accessible={false}>
    <Rect width="128" height="128" rx="30" fill="#111827" />
    <G rotation={45} origin="64, 64"><Rect x="58" y="22" width="12" height="84" rx="6" fill="#9CA3AF" /><Circle cx="64" cy="26" r="13" fill="#9CA3AF" /><Rect x="60" y="10" width="8" height="16" fill="#111827" /></G>
    <G rotation={-45} origin="64, 64"><Rect x="58" y="22" width="12" height="84" rx="6" fill="#9CA3AF" /><Rect x="61" y="14" width="6" height="12" rx="2" fill="#9CA3AF" /></G>
    <Path d="M34 78C34 54 48 42 64 42C80 42 94 54 94 78Z" fill="#FBBF24" stroke="#111827" strokeWidth="3" />
    <Rect x="28" y="76" width="72" height="11" rx="5.5" fill="#FBBF24" stroke="#111827" strokeWidth="3" />
    <Rect x="60" y="42" width="8" height="22" rx="2" fill="#111827" />
  </Svg>;
}
