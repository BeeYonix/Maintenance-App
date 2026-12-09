export const KEYS = [0, .14, .22, .28, .34, .42, .50, .58, .64, .70, .80, 1];
export const THETA = [-16.5, -16.5, 41.8, 50.1, 50.1, 23.7, 2.5, -1.5, -1.5, 2.5, -16.5, -16.5];
export const PHI = [-2.5, -2.5, -41.5, -23.2, -23.2, -38.7, -26.7, 10.2, 10.2, -26.7, -2.5, -2.5];
export const PSI = [108.9, 108.9, 89.7, 63.1, 63.1, 105, 114.1, 81.3, 81.3, 114.1, 108.9, 108.9];
const BLOCK_X = [430, 285, 285, 285, 285, 245, 190, 190, 190, 190, 190, 190];
const BLOCK_Y = [646, 646, 646, 646, 646, 520, 490, 560, 560, 560, 560, 560];
const rad = (degrees: number) => { 'worklet'; return degrees * Math.PI / 180; };

export function sample(t: number, values: number[]) {
  'worklet';
  if (t <= 0) return values[0]!;
  for (let i = 1; i < KEYS.length; i++) {
    if (t <= KEYS[i]!) {
      const p = (t - KEYS[i - 1]!) / (KEYS[i]! - KEYS[i - 1]!);
      const eased = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      return values[i - 1]! + (values[i]! - values[i - 1]!) * eased;
    }
  }
  return values[values.length - 1]!;
}

export function armFrame(t: number) {
  'worklet';
  const theta = rad(sample(t, THETA));
  const a1 = theta + rad(sample(t, PHI));
  const a2 = a1 + rad(sample(t, PSI));
  const ex = 70 + 135 * Math.sin(theta), ey = 620 - 135 * Math.cos(theta);
  const wx = ex + 125 * Math.cos(a1), wy = ey + 125 * Math.sin(a1);
  return { ex, ey, wx, wy, a2, bx: t >= .34 && t < .58 ? wx : sample(t, BLOCK_X), by: t >= .34 && t < .58 ? wy + 56 : sample(t, BLOCK_Y) };
}

export function clawPath(wx: number, wy: number, angle: number, points: [number, number][]) {
  'worklet';
  const c = Math.cos(angle), s = Math.sin(angle);
  return `M${points.map(([x, y]) => `${(wx + x * c - y * s).toFixed(1)} ${(wy + x * s + y * c).toFixed(1)}`).join('L')}Z`;
}
