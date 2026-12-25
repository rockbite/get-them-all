import { BufferGeometry, Float32BufferAttribute } from 'three/webgpu';

/** The cone and landing ring share the glow and cockpit draw. */
export function tractorBeam() {
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const rings = [
    // radius, height, opacity
    [0, 0, 0.91],
    [0.7, 0, 0.76],
    [0.97, 0, 0.54],
    [1.07, 0, 0.16],
    [1.5, 0, 0],
    [1, 0, 0.21],
    [0.82, 0.25, 0.29],
    [0.42, 0.92, 0.67],
    [0.41, 1, 0.92],
  ];
  const sides = 22;
  for (const [j, [r, h, alpha]] of rings.entries()) {
    for (let i = 0; i < sides; i++) {
      const a = (2 * Math.PI * i) / sides;
      positions.push(Math.sin(a) * r, h, Math.cos(a) * r);
      colors.push(0.61 + h * 0.32, 1, 0.055 + h * 0.29, alpha);
      if (!j || j === 5) continue;
      const k = (j - 1) * sides + i,
        next = (j - 1) * sides + ((i + 1) % sides);
      indices.push(k, next, k + sides, next, next + sides, k + sides);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  return geometry;
}

// Glow and falloff are baked into the pulse strip. Only its transform changes.
export function pulseRing() {
  const p: number[] = [],
    c: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16;
    for (const [r, alpha] of [
      [0.86, 0],
      [0.973, 0.66],
      [1, 0.98],
      [1.1, 0],
    ]) {
      p.push(Math.sin(a) * r, 0, Math.cos(a) * r);
      c.push(0.86, 1, 0.37, alpha);
    }
    for (let j = 0; j < 3; j++) {
      const k = 4 * i + j,
        l = (k + 4) % 128;
      indices.push(k, l, k + 1, l, l + 1, k + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setAttribute('color', new Float32BufferAttribute(c, 4));
  g.setIndex(indices);
  return g;
}
