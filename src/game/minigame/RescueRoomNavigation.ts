import type { RescueRoomLayout } from './RescueLayout';

const body = .24;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Small authored passages use a retained corner graph, including zombie pursuit around walls. */
export class RescueRoomNavigation {
  private readonly corners;
  private readonly distances: Float64Array;
  x = 0;
  z = 0;

  constructor(private readonly room: Pick<RescueRoomLayout, 'floor' | 'corners'>) {
    this.corners = room.corners ?? [];
    const n = this.corners.length;
    this.distances = new Float64Array(n * n).fill(Infinity);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = this.corners[i], b = this.corners[j];
      if (this.clear(a[0], a[1], b[0], b[1])) this.distances[i * n + j] = Math.hypot(a[0] - b[0], a[1] - b[1]);
    }
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
      this.distances[i * n + j] = Math.min(this.distances[i * n + j], this.distances[i * n + k] + this.distances[k * n + j]);
  }

  constrain(point: { x: number; z: number }) {
    let best = Infinity, x = point.x, z = point.z;
    for (const box of this.room.floor) {
      const px = clamp(point.x, box[0] + body, box[2] - body), pz = clamp(point.z, box[1] + body, box[3] - body);
      const distance = (px - point.x) ** 2 + (pz - point.z) ** 2;
      if (distance < best) { best = distance; x = px; z = pz; }
    }
    point.x = x; point.z = z;
  }

  /** Interval coverage tests the entire segment against the union, with no per-frame allocations. */
  clear(x: number, z: number, endX: number, endZ: number) {
    const dx = endX - x, dz = endZ - z;
    let covered = 0;
    for (let pass = 0; pass <= this.room.floor.length; pass++) {
      let next = covered;
      for (const box of this.room.floor) {
        let low = 0, high = 1;
        for (let axis = 0; axis < 2; axis++) {
          const origin = axis ? z : x, delta = axis ? dz : dx;
          const min = box[axis] + body, max = box[axis + 2] - body;
          if (Math.abs(delta) < .000001) { if (origin < min - .00001 || origin > max + .00001) high = -1; }
          else {
            const a = (min - origin) / delta, b = (max - origin) / delta;
            low = Math.max(low, Math.min(a, b)); high = Math.min(high, Math.max(a, b));
          }
        }
        if (low <= covered + .00001 && high >= low) next = Math.max(next, high);
      }
      if (next >= 1 - .00001) return true;
      if (next === covered) return false;
      covered = next;
    }
    return false;
  }

  toward(x: number, z: number, endX: number, endZ: number) {
    this.x = endX; this.z = endZ;
    if (this.clear(x, z, endX, endZ)) return;
    let best = Infinity;
    const n = this.corners.length;
    for (let i = 0; i < n; i++) {
      const start = this.corners[i];
      if (!this.clear(x, z, start[0], start[1])) continue;
      for (let j = 0; j < n; j++) {
        const end = this.corners[j];
        if (!this.clear(end[0], end[1], endX, endZ)) continue;
        const length = Math.hypot(x - start[0], z - start[1]) + this.distances[i * n + j] + Math.hypot(endX - end[0], endZ - end[1]);
        if (length < best) { best = length; this.x = start[0]; this.z = start[1]; }
      }
    }
  }
}
