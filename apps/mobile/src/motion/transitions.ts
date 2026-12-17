import { duration, ease } from './tokens';

// These screens are state views inside one Expo Router route, not stack routes.
// The same presets drive ScreenTransition at each view switch.
export const forwardSlide = { enter: 320, exit: 260, easing: ease.emphasized } as const;
export const modalSheet = { enter: duration.slow, exit: 280, easing: ease.decelerate } as const;
export const fadeThrough = { enter: duration.base, exit: 120, easing: ease.standard } as const;
export const crossFade = { enter: 180, exit: 150, easing: ease.standard } as const;
export const none = { enter: 0, exit: 0, easing: ease.standard } as const;
export const transitions = { forwardSlide, modalSheet, fadeThrough, crossFade, none } as const;
export type TransitionPreset = keyof typeof transitions;
