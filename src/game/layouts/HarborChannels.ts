import { CanalFootprint } from './CanalFootprint';
import { gateAxis } from '../gate/GateContact';
import { ferry, type StationPlace } from '../stations/StationLayout';

/** Low-water basins swept by the unlocked boats. Coordinates are relative to the gate rim. */
export class HarborChannels {
  private readonly canals: CanalFootprint[] = [];
  contains(side: number, depth: number, inset = 0) {
    return this.canals.some((canal) => canal.contains(side, depth, inset));
  }
  private readonly route: { side: number; depth: number; sign: number }[] = [];

  rebuild(places: readonly StationPlace[], mask: number, radius: number) {
    this.route.length = this.canals.length = 0;
    for (const p of places) {
      if (!(mask & (1 << p.index))) continue;
      this.canals.push(new CanalFootprint(p, radius));
      const cos = Math.cos(p.angle),
        sin = Math.sin(p.angle);
      const sign = Math.sign(p.center.x * gateAxis.z - p.center.z * gateAxis.x);
      for (let i = 0; i <= 6; i++) {
        const t = i / 6,
          across = ferry.parkedX + ferry.gangwayX,
          forward = 1 + 9 * t;
        const x = p.center.x + cos * across + sin * forward;
        const z = p.center.z - sin * across + cos * forward;
        this.route.push({
          side: x * gateAxis.z - z * gateAxis.x,
          depth: x * gateAxis.x + z * gateAxis.z - radius,
          sign,
        });
      }
    }
  }

  outerBank(depth: number, sign: number, bank: number) {
    let outer = bank * sign;
    for (const p of this.route) {
      if (p.sign !== sign) continue;
      const dz = p.depth - depth;
      if (Math.abs(dz) < 2.75) outer = Math.max(outer, p.side * sign + Math.sqrt(2.75 ** 2 - dz * dz));
    }
    return outer * sign;
  }
}
