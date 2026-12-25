import { Vector3 } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { Pool } from './Molten';
import { Shapes } from './Shapes';
import { ease, spill } from './Timing';
import { trapRadius } from './TrapSites';

// Rounded, tumbling basalt crust over a bright molten centre. Separate
// patches leave orange fissures across the silhouette as the rock turns.
function lavaBomb() {
  const core = new Shapes().oval(0xff9112, 0, 0, 0, 0.632, 0.683, 0.648, 13);
  for (let i = 0; i < 11; i++) {
    const y = ((i + 0.5) * 2) / 11 - 1,
      yaw = 2.4 * i;
    const crust = new Shapes().turn(
      [
        [0.49, 0.352, 0xff4704],
        [0.62, 0.319, 0xe63804],
        [0.669, 0.248, 0x722324],
        [0.719, 0.134, 0x48242a],
        [0.73, 0, 0x6a3530],
      ],
      6
    );
    core.mount(crust, 0, 0, 0, yaw, Math.acos(y));
  }
  return core;
}

export class Eruption {
  private readonly body;
  private readonly drops;
  private readonly mark;
  private readonly pool;
  private readonly origin = new Vector3();
  private previous = -1;

  constructor(scene: EventClassScene) {
    this.body = lavaBomb().part(scene, false);
    this.body.name = 'Molten boulder';
    this.body.paint.color.setRGB(1.62, 1.26, 1);
    this.pool = new Pool(scene, trapRadius);
    this.pool.part.name = 'Lava impact';
    this.mark = new Shapes()
      .turn(
        [
          [0.031, 0.72, 0xffbc47],
          [0.032, 0.81, 0xffe364],
          [0.032, 0.918, 0xfd6114],
          [0.021, 1, 0xd74619],
        ],
        22
      )
      .part(scene, false);
    this.mark.name = 'Impact ring';
    this.drops = Array.from({ length: 9 }, (_, i) => {
      const drop = new Shapes()
        .turn(
          [
            [-1.68, 0, 0xf83e09],
            [-0.31, 0.67, 0xff6f0c],
            [0.34, 0.84, 0xffa219],
            [0.86, 0.52, 0xffcc49],
            [1, 0, 0xffed9a],
          ],
          7
        )
        .part(scene, false);
      drop.paint.color.setRGB(1.7, 1.28, 1);
      return { drop, a: i * 2.4, size: 0.08 + 0.039 * (i % 4) };
    });
    this.hide();
  }

  private hide() {
    this.body.visible = this.pool.part.visible = this.mark.visible = false;
    for (const { drop } of this.drops) drop.visible = false;
  }

  // Ballistic arc in world space. Vertical velocity turns down sharply
  // before impact, with progressively older drops tracing the same parabola.
  private arc(position: Vector3, u: number, x: number, z: number) {
    const start = this.origin;
    position.set(
      start.x + (x - start.x) * u,
      start.y * (1 - u) + 0.26 * u + 13.4 * u * (1 - u),
      start.z + (z - start.z) * u
    );
  }

  update(s: Record<string, number>, crater: Vector3) {
    const t = s.spill;
    if (t < 0 || t >= spill.stone + 0.23) {
      if (this.previous >= 0) this.hide();
      this.previous = -1;
      return;
    }
    if (t <= spill.launch || this.previous < 0 || t < this.previous) this.origin.copy(crater);
    this.previous = t;
    const { body, mark, pool } = this;
    const u = (t - spill.launch) / (spill.open - spill.launch);
    const age = t - spill.open;
    const { x, z } = s;
    body.visible = u >= 0 && age < 0.11;
    if (body.visible) {
      this.arc(body.position, Math.min(u, 1), x, z);
      const squash = ease(age / 0.11);
      const size = (0.66 + 0.42 * ease(u / 0.19)) * (1 - squash);
      body.scale.set(size, size * (1 + 0.27 * u * u), size);
      body.rotation.set(u * 4.2, u * 5.19, u * 2.17);
    }
    mark.visible = u > 0.24 && age < 0.29;
    if (mark.visible) {
      mark.position.set(x, 0, z);
      const radius = age < 0 ? 0.41 + 0.8 * ease((u - 0.24) / 0.76) : 1.21 + 0.39 * ease(age / 0.29);
      mark.scale.set(radius, 1 - ease(age / 0.29), radius);
    }
    for (let i = 0; i < this.drops.length; i++) {
      const { drop, a, size } = this.drops[i];
      const tail = u - (0.039 + i * 0.021);
      if (age < 0) {
        drop.visible = tail > 0;
        if (!drop.visible) continue;
        this.arc(drop.position, tail, x, z);
        const width = 0.17 + i * 0.046;
        drop.position.x += width * Math.cos(a);
        drop.position.z += width * Math.sin(a);
        drop.scale.setScalar(size * (1.42 - 0.065 * i));
        const vy = 13.4 * (1 - 2 * tail) + 0.26 - this.origin.y;
        drop.rotation.set(
          Math.atan2(Math.hypot(x - this.origin.x, z - this.origin.z), vy),
          Math.atan2(x - this.origin.x, z - this.origin.z),
          0,
          'YXZ'
        );
      } else {
        const k = age / (0.47 + 0.08 * (i % 4));
        drop.visible = k < 1;
        if (!drop.visible) continue;
        const d = 0.12 + (1.01 + 0.19 * (i % 3)) * k;
        drop.position.set(x + Math.cos(a) * d, 0.09 + (4.8 + 1.35 * (i % 4)) * k * (1 - k), z + Math.sin(a) * d);
        drop.rotation.set(0.47 + 2.38 * k, Math.PI / 2 - a, 0, 'YXZ');
        drop.scale.setScalar(size * 1.41 * (1 - ease((k - 0.55) / 0.45)));
      }
    }
    pool.part.visible = age >= 0;
    if (!pool.part.visible) return;
    const cool = ease((t - spill.set) / (spill.stone - spill.set));
    const fade = ease((t - spill.stone + 0.1) / 0.33);
    pool.part.position.set(x, 0.019, z);
    const scale = (0.4 + 0.6 * ease(age / 0.14) + 0.09 * Math.sin(16 * age) * Math.exp(-4 * age)) * (1 - fade);
    pool.part.scale.set(scale, 1 - fade, scale);
    pool.part.paint.color.setRGB(1.7 - 1.38 * cool, 1.36 - 1.12 * cool, 1 - 0.8 * cool);
    pool.update(Math.min(age, spill.set - spill.open));
  }
}
