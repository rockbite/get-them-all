import { Shapes } from './Shapes';

// Enamel, sun-faded canvas, smoked glass and rubber shared by the rescue service.
export const cream = 0xfff4d9,
  coral = 0xff5437,
  red = 0xc43127,
  sun = 0xffb21b;
export const teal = 0x05bda7,
  coast = 0x087386,
  brass = 0xe28a2b,
  alloy = 0xb1bdc2;
export const ink = 0x233448,
  tread = 0x272639,
  glass = 0x195064,
  sky = 0x58bbc9,
  light = 0xfff09c;

export function emblem(size: number, color = cream) {
  return new Shapes().box(color, 0, 0, 0, size, size * 0.33, 0.022).box(color, 0, 0, 0.003, size * 0.33, size, 0.022);
}

export function beacon() {
  return new Shapes().turn(
    [
      [0, 0.142, ink],
      [0.063, 0.142, ink],
      [0.082, 0.124, alloy],
      [0.09, 0.116, red],
      [0.2, 0.107, coral],
      [0.236, 0.082, sun],
      [0.245, 0, light],
    ],
    9
  );
}

// The pale diagonal reflection and shaded lower rubber gasket are baked into the pane.
export function pane(width: number, height: number, frame = ink) {
  return new Shapes()
    .relief(0, 0, 0, width / 2, height / 2, frame, 12, 0.31)
    .relief(0, 0.007, 0.007, width / 2 - 0.035, height / 2 - 0.033, glass, 12, 0.35)
    .strip([
      [
        [-width * 0.36, -height * 0.22, 0.014, glass],
        [-width * 0.16, -height * 0.22, 0.014, glass],
      ],
      [
        [-width * 0.02, height * 0.35, 0.014, sky],
        [width * 0.18, height * 0.35, 0.014, sky],
      ],
    ]);
}

export function wheel(r: number, w: number, hub: number, rugged = false) {
  const part = new Shapes().turn(
    [
      [-w, 0, tread],
      [-w, r * 0.84, tread],
      [-w * 0.58, r, tread],
      [w * 0.61, r, 0x343544],
      [w * 0.89, r * 0.91, tread],
      [w, r * 0.63, ink],
      [w * 0.91, r * 0.6, alloy],
      [w * 0.98, r * 0.46, hub],
      [w * 1.09, r * 0.24, hub],
      [w * 1.11, 0, cream],
    ],
    12
  );
  if (rugged)
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      part.mount(new Shapes().box(0x373742, 0, 0, r * 0.955, r * 0.29, w * 1.55, 0.073), 0, 0, 0, a);
    }
  return part;
}
