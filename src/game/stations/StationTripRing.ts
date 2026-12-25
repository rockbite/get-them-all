import { BufferGeometry, Float32BufferAttribute, SRGBColorSpace } from 'three/webgpu';
import type { DecalBatch } from '../batch/DecalBatch';
import type { SceneSettings } from '../settings';
import { stationFootprintRadius, type StationPlace } from './StationLayout';

const steps = 96, halfStroke = .18;
// Transparent space outside the painted line gives the shader room to soften its edges at game scale.
const ribbonHalfWidth = halfStroke * 4;

/** A fixed ribbon in the shared ground draw. Only its sweep uniform changes during a trip. */
export class StationTripRing {
  readonly part;
  private readonly radius: number;

  constructor(batch: DecalBatch, private readonly place: StationPlace) {
    this.radius = stationFootprintRadius[place.type];
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, angle = t * 2 * Math.PI - Math.PI / 2;
      const x = Math.cos(angle), z = Math.sin(angle);
      for (const side of [-1, 1]) {
        const r = this.radius + side * ribbonHalfWidth;
        positions.push(r * x, .017, r * z);
        uvs.push(t, side * ribbonHalfWidth / halfStroke);
      }
      if (i > 0) {
        const a = (i - 1) * 2;
        indices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    this.part = batch.part(geometry, 1);
    this.part.sweepProgress = 0;
    this.part.visible = false;
    this.part.name = 'Manual trip floor ring';
  }

  apply(settings: SceneSettings) {
    const paint = this.part.color;
    const hsl = { h: 0, s: 0, l: 0 };
    const floor = paint.set(settings.floorColor).getHSL(hsl, SRGBColorSpace).l;
    const wheel = paint.set(settings.doorColor).getHSL(hsl, SRGBColorSpace);
    // Keep the wheel hue legible through the translucent stroke on both light and dark floors.
    const lightness = floor >= .5 ? Math.min(wheel.l, floor - .35) : Math.max(wheel.l, floor + .35);
    paint.setHSL(wheel.h, wheel.s, lightness, SRGBColorSpace);
  }

  placeAtStation() {
    const { center, angle } = this.place;
    this.part.position.set(center.x, 0, center.z);
    this.part.rotation.y = angle;
  }

  update(progress: number | undefined) {
    this.part.visible = progress !== undefined && progress < 1;
    if (this.part.visible) this.part.sweepProgress = progress;
  }

  hit(x: number, z: number, tolerance: number) {
    if (!this.part.visible) return false;
    const { center } = this.place;
    const distance = Math.hypot(x - center.x, z - center.z);
    return Math.abs(distance - this.radius) <= halfStroke + tolerance;
  }
}
