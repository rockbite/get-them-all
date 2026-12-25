// Seconds from the first rumble through launch, impact, cooling and recovery.
export const spill = { launch: 0.51, open: 1.53, set: 2.37, stone: 3.1, end: 5.2 };
// The helicopter rescue, from the receipt. Its water seals the crater, then the
// gray passengers start walking again. When protection ends, the plug
// cracks off over `reform` seconds and the spills start again.
export const sealing = 1.7,
  sealed = 3,
  collapse = 3.65,
  rubble = 4.8,
  reform = 3.4;
export const clamp = (v: number) => Math.min(1, Math.max(0, v));
export function ease(v: number) {
  const u = clamp(v);
  return u * u * (3 - 2 * u);
}
export const windowed = (t: number, a: number, b: number, c: number, d: number) =>
  ease((t - a) / (b - a)) - ease((t - c) / (d - c));
