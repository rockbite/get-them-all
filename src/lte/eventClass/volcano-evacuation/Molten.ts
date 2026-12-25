import { Color } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { Shapes } from './Shapes';

// A retained surface for the molten splash at impact.
const hot = new Color(0xffb43c),
  warm = new Color(0xff7c1e),
  deep = new Color(0xe8460e),
  rim = new Color(0xa82a0a);
const mixed = new Color();

function paint(colors: Float32Array, i: number, a: Color, b: Color, k: number) {
  mixed.copy(a).lerp(b, Math.min(1, Math.max(0, k)));
  colors[3 * i] = mixed.r;
  colors[3 * i + 1] = mixed.g;
  colors[3 * i + 2] = mixed.b;
}

// From the middle out to the edge: radius fraction and height of a domed,
// meniscus-edged pool.
const rings = [
  [0, 0.068],
  [0.3, 0.066],
  [0.58, 0.06],
  [0.8, 0.048],
  [0.93, 0.03],
  [1, 0.008],
];
const sides = 36;

/** A round pool of lava whose edge creeps and wobbles while it is liquid. */
export class Pool {
  readonly part;
  private readonly position;
  private readonly color;

  constructor(
    scene: EventClassScene,
    private readonly radius: number
  ) {
    const grid = rings.map(([r]) =>
      Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        return [Math.cos(a) * r, 0, Math.sin(a) * r, 0xff7a1c];
      })
    );
    this.part = new Shapes().strip(grid, true).part(scene, false);
    this.position = this.part.geometry.getAttribute('position');
    this.color = this.part.geometry.getAttribute('color');
  }

  /** `clock` advances only while the lava is liquid, so the shape freezes as it sets. */
  update(clock: number) {
    const p = this.position.array as Float32Array,
      c = this.color.array as Float32Array;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const edge =
        this.radius *
        (1 +
          0.075 * Math.sin(3 * a + 1.3 * clock) +
          0.05 * Math.sin(5 * a - 2.1 * clock + 1) +
          0.03 * Math.sin(8 * a + 3.3 * clock));
      const cos = Math.cos(a),
        sin = Math.sin(a);
      for (let j = 0; j < rings.length; j++) {
        const [r, h] = rings[j];
        const n = j * sides + i;
        const swell = 1 + 0.12 * Math.sin(2.6 * clock - 5 * r + a) * (1 - r);
        p[3 * n] = cos * r * edge;
        p[3 * n + 1] = h * swell;
        p[3 * n + 2] = sin * r * edge;
        // Bright rings drift outward over a swirling hot core.
        const band = 0.5 + 0.5 * Math.sin(r * 7 - clock * 2.4 + 1.4 * Math.sin(2 * a + 0.6 * clock));
        if (r < 0.65) paint(c, n, warm, hot, 0.45 + 0.55 * band * (1 - r));
        else if (r < 0.95) paint(c, n, deep, warm, 0.25 + 0.55 * band);
        else paint(c, n, rim, deep, 0.25 * band);
      }
    }
    this.position.needsUpdate = this.color.needsUpdate = true;
    this.part.geometry.computeVertexNormals();
    this.part.needsUpdate = true;
  }
}
