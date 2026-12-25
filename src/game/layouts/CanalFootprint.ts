import { gateAxis } from '../gate/GateContact';
import { ferry, type StationPlace } from '../stations/StationLayout';

const halfWidth = 1.9,
  near = -2.55,
  far = 12.5;
const bow = 2.3, approachHalfWidth = 1.05;
const taper = (halfWidth - approachHalfWidth) / (far - bow);

/** The channel swept by a rescue boat, in the layout's side/depth coordinates. */
export class CanalFootprint {
  private readonly x: number;
  private readonly z: number;
  private readonly cos: number;
  private readonly sin: number;
  readonly mask: number;

  constructor(place: StationPlace, radius: number) {
    const angle = place.angle - Math.atan2(gateAxis.x, gateAxis.z);
    const rounded = (v: number) => Math.round(v * 1e8) / 1e8;
    this.cos = rounded(Math.cos(angle));
    this.sin = rounded(Math.sin(angle));
    this.x = rounded(place.center.x * gateAxis.z - place.center.z * gateAxis.x);
    this.z = rounded(place.center.x * gateAxis.x + place.center.z * gateAxis.z - radius);
    this.mask = 1 << place.index;
  }

  contains(x: number, z: number, inset = 0) {
    const dx = x - this.x,
      dz = z - this.z;
    const across = dx * this.cos - dz * this.sin - ferry.parkedX - ferry.gangwayX;
    const along = dx * this.sin + dz * this.cos;
    const width = halfWidth - Math.max(0, along - bow) * taper;
    return Math.abs(across) <= width - inset && along >= near + inset && along <= far - inset;
  }

  /** The bake clips against these same six edges, including when a berth is rotated. */
  boundary(edge: number, x: number, z: number) {
    const dx = x - this.x,
      dz = z - this.z;
    if (edge < 2) {
      const across = dx * this.cos - dz * this.sin - ferry.parkedX - ferry.gangwayX;
      return halfWidth + (edge === 0 ? across : -across);
    }
    const along = dx * this.sin + dz * this.cos;
    if (edge < 4) return edge === 2 ? along - near : far - along;
    const across = dx * this.cos - dz * this.sin - ferry.parkedX - ferry.gangwayX;
    return halfWidth - (along - bow) * taper + (edge === 4 ? across : -across);
  }
}
