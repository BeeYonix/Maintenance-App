import { Easing } from 'react-native';

export const duration = { fast: 150, base: 250, slow: 350, hero: 450 } as const;
export const ease = {
  standard: Easing.bezier(0.2, 0, 0, 1),
  decelerate: Easing.bezier(0, 0, 0.2, 1),
  accelerate: Easing.bezier(0.4, 0, 1, 1),
  emphasized: Easing.bezier(0.22, 1, 0.36, 1),
} as const;
export const background = '#111827';
export const overlay = 'rgba(5,10,20,0.6)';
