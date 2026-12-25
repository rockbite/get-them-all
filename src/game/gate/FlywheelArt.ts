import { BarrierRun } from './BarrierGeometry';

/** Raised hardware on the axle. The native wheel adds one counterweight per purchase. */
export class FlywheelArt {
  private readonly ring = new BarrierRun(48, true);
  private readonly spokes = Array.from({length:4}, () => new BarrierRun(1));
  private readonly weights = Array.from({length:5}, () => new BarrierRun(4, true));
  readonly runs = [this.ring, ...this.spokes, ...this.weights];
  level = 0;
  ballast = 0;

  reshape(level: number, radius: number, height: number, coreHub: number, ballast = 0) {
    this.level = level;
    this.ballast = ballast;
    for (const run of this.runs) run.active = false;
    if (!level && !ballast) return;
    const axle = .9 * Math.max(.36, .085 * radius);
    const outer = Math.max(.27 * radius, 2.8 * axle) * (level ? 1 : .72);
    const width = (.20 + .05 * ballast) * outer;
    const lift = (1.10 + .22 * coreHub) * height;
    const ring = this.ring;
    ring.active = true;
    ring.radius = outer - width / 2;
    ring.length = 2 * Math.PI * ring.radius;
    ring.height = .12 * height;
    ring.lift = lift;
    ring.thickness = width;

    for (const [i, spoke] of this.spokes.entries()) {
      spoke.active = true;
      spoke.angle = i * Math.PI / 2;
      spoke.x = .8 * axle * Math.cos(spoke.angle);
      spoke.z = .8 * axle * Math.sin(spoke.angle);
      spoke.length = outer - width - .8 * axle + .025;
      spoke.thickness = .045 * outer;
      spoke.height = .75 * ring.height;
      spoke.lift = lift;
      spoke.shade = .68;
    }
    const count = Math.max(1, level);
    for (let i = 0; i < count; i++) {
      const weight = this.weights[i];
      weight.active = true;
      weight.radius = ring.radius;
      weight.angle = i * 2 * Math.PI / count - .135;
      weight.length = .27 * ring.radius;
      weight.thickness = 1.12 * width;
      weight.height = 1.6 * ring.height;
      weight.lift = lift;
      weight.shade = .32;
    }
  }
}
