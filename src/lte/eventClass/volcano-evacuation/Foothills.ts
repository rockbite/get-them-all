import { DataTexture, LinearFilter } from 'three/webgpu';
import { Shapes } from './Shapes';

const turn = 2 * Math.PI;

// The larger cones sit on the outer banks, clear of the moving vehicles.
// Positions relative to the gate rim, base radius, lava bearing.
const vents = [
  [-7.14, 2.05, 1.55, -0.33],
  [7.09, 17.23, 3.08, -0.86],
  [-7.71, 22.36, 1.89, 1.41],
  [-5.88, 48.14, 3.06, 0.36],
];
const rocks = [
  [-5.65, 2.84, 0.48],
  [-7.94, 3.78, 0.33],
  [6.89, 6.88, 0.74],
  [4.16, 17.95, 0.5],
  [3.66, 18.56, 0.29],
  [-5.95, 21.75, 0.54],
  [-5.88, 22.58, 0.25],
  [7.48, 20.68, 0.53],
  [-6.83, 28.36, 0.65],
  [-7.73, 28.17, 0.36],
  [7.61, 32.46, 0.74],
  [6.94, 33.15, 0.36],
  [-2.66, 48.04, 0.76],
  [-1.62, 48.51, 0.45],
];

function cone(s: Shapes, x: number, z: number, size: number, yaw: number) {
  // Two thin pours share the silhouette of the rounded clay cone.
  // Each sector starts and ends with a closely spaced pair of rim vertices
  // to keep the seam crisp without high tessellation or a separate shell.
  const profile = [
    [1.04, -0.023, 0x805853],
    [0.982, 0.071, 0x946962],
    [0.746, 0.39, 0xaa7870],
    [0.556, 0.73, 0xae8078],
    [0.453, 0.91, 0xb58a81],
    [0.398, 0.963, 0xb8897d],
    [0.343, 0.978, 0xbb897d],
    [0.298, 0.923, 0xae7262],
    [0.288, 0.877, 0xff6112],
    [0.154, 0.886, 0xff700e],
    [0, 0.891, 0xff8515],
  ];
  const rows = profile.map(([r, h, c], i) => {
    const row: number[][] = [];
    // Vary the course of each pour as it rounds the shoulder.
    const left = yaw + 0.14 * Math.sin(0.94 * i),
      right = yaw + 1.72 + 0.12 * Math.cos(0.83 * i + 0.5);
    for (const [start, end, steps] of [
      [left, right, 6],
      [right, left + turn, 16],
    ]) {
      const w = 0.122 + 0.069 * h;
      const add = (a: number, hot: boolean) => {
        const radius = r * size * (1 + 0.043 * Math.sin(3 * a + 0.2) + 0.031 * Math.cos(5 * a));
        const y = size * (h - 0.042 * (hot && i < 8 ? Math.max(0, h) : 0));
        row.push([x + radius * Math.sin(a), y, z + radius * Math.cos(a), hot ? 0xff6810 : c, hot || i >= 8 ? 1.24 : 1]);
      };
      add(start - w, true);
      add(start + w, true);
      for (let j = 0; j <= steps; j++) add(start + w + 0.023 + ((end - start - 2 * w - 0.046) * j) / steps, false);
    }
    return row;
  });
  s.strip(rows, true);
}

// A low, rounded boulder on land, or the same silhouette lying in the flow.
export function basalt(s: Shapes, x: number, y: number, z: number, r: number, h: number, color: number) {
  s.strip(
    [
      [1.01, -0.12, 0.63],
      [1, 0.16, 0.78],
      [0.87, 0.58, 0.94],
      [0.6, 0.9, 1],
      [0.36, 1, 1.05],
      [0, 1.02, 1.05],
    ].map(([w, t, k]) =>
      Array.from({ length: 11 }, (_, j) => {
        const a = (j * turn) / 11;
        const radius = r * w * (1 + 0.088 * Math.sin(3 * a + x) + 0.077 * Math.cos(2 * a + z));
        return [x + radius * Math.sin(a) + r * t * 0.08, y + h * t, z + 0.84 * radius * Math.cos(a), color, k];
      })
    ),
    true
  );
}

export function foothills(s: Shapes) {
  for (const [x, z, r, yaw] of vents) cone(s, x, z, r, yaw);
  for (const [x, z, r] of rocks) basalt(s, x, 0, z, r, r * 0.91, 0xb18a82);
}

// Bake the static contact shadows once, independent of camera scale.
// 10 samples/unit over a 24 x 56 area. The flat ash stays uniform elsewhere.
export function contacts() {
  const w = 240,
    h = 560,
    pixels = new Uint8Array(w * h * 4).fill(255);
  for (const [x, z, r] of [...vents, ...rocks]) {
    const cx = (x + 12) * 10,
      cz = (z + 3) * 10;
    const radius = 10 * r;
    const pad = Math.ceil(radius * 1.56 + 2);
    for (let j = Math.max(0, Math.floor(cz) - pad); j <= Math.min(h - 1, cz + pad); j++)
      for (let i = Math.max(0, Math.floor(cx) - pad); i <= Math.min(w - 1, cx + pad); i++) {
        const u = i + 0.5 - cx,
          v = j + 0.5 - cz;
        const d = Math.hypot(u, v);
        const shadow = Math.hypot(u - radius * 0.22, v - radius * 0.09);
        const shade = Math.min(1, Math.max(0, (d - 0.73 * radius) / (0.54 * radius + 1.3)));
        const shade2 = Math.min(1, Math.max(0, (shadow - 0.81 * radius) / (0.55 * radius + 2)));
        pixels[4 * (w * j + i)] *= 0.46 + 0.33 * shade + 0.21 * shade2;
      }
  }
  const map = new DataTexture(pixels, w, h);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
