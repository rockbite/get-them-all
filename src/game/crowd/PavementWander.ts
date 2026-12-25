import type { StationPlace } from '../stations/StationLayout';
import { gateAxis, type GateContact } from '../gate/GateContact';
import type { EntrancePavement } from './EntranceWalk';
import type { PavementBody } from './PavementBodies';

interface Walker { readonly body: PavementBody; readonly serial: number }
interface Roam {
  seed: number; x: number; z: number; turnAt: number; speed: number; phase: number; stalled: number;
}

function random(route: Roam) {
  route.seed = (Math.imul(route.seed, 1664525) + 1013904223) >>> 0;
  return route.seed / 0x100000000;
}

/** Diverted riders pick independent destinations on the pavement between and beside the stations. */
export class PavementWander {
  private readonly routes = new WeakMap<PavementBody, Roam>();
  private lastLip = 0;
  private depth = 0;
  private halfWidth = 0;

  constructor(private readonly places: readonly StationPlace[]) {}

  forget(p: Walker) { this.routes.delete(p.body); }

  private chooseLeg(route: Roam, b: PavementBody, seconds: number, ground: EntrancePavement, lip: number) {
    if (lip !== this.lastLip) {
      this.lastLip = lip;
      this.depth = lip + 9;
      this.halfWidth = 6;
      for (const { center } of this.places) {
        this.depth = Math.max(this.depth, center.x * gateAxis.x + center.z * gateAxis.z + 2.5);
        this.halfWidth = Math.max(this.halfWidth, Math.abs(center.x * gateAxis.z - center.z * gateAxis.x) + 3.5);
      }
    }
    const front = Math.max(2.5, lip - 2);
    for (let i = 0; i < 20; i++) {
      let side: number, depth: number;
      if (i < 8 && (!route.speed || random(route) < .55)) {
        // Fan out from the train before crossing the plaza. Try other exits if a heading is blocked.
        const heading = route.speed ? random(route) * 2 * Math.PI : route.phase + i * 2.399963;
        const distance = (route.speed ? 4 : 2) + random(route) * 4;
        side = b.x * gateAxis.z - b.z * gateAxis.x + Math.cos(heading) * distance;
        depth = b.x * gateAxis.x + b.z * gateAxis.z + Math.sin(heading) * distance;
        if (Math.abs(side) > this.halfWidth || depth < front || depth > this.depth) continue;
      } else {
        side = (random(route) * 2 - 1) * this.halfWidth;
        depth = front + random(route) * (this.depth - front);
      }
      const x = gateAxis.x * depth + gateAxis.z * side, z = gateAxis.z * depth - gateAxis.x * side;
      if ((x - b.x) ** 2 + (z - b.z) ** 2 < (route.speed ? 16 : 4) || x*x + z*z < (lip + .8)**2 || !ground.canStand(x, z)) continue;
      route.x = x;
      route.z = z;
      break;
    }
    route.speed = 1.6 + random(route) * .9;
    route.turnAt = seconds + 3.5 + random(route) * 4;
    route.stalled = 0;
    b.directX = Infinity;
    b.waypoint = b.routing = false;
    b.streetRoute = false;
    // The end of a gangway can lie inside its padded footprint. Walk off it before turning.
    ground.leaveOutlet(b, route.x - b.x, route.z - b.z);
  }

  step(p: Walker, dt: number, seconds: number, ground: EntrancePavement, lip: number, contact: GateContact) {
    if (dt <= 0) return;
    const b = p.body;
    let route = this.routes.get(b);
    if (!route) {
      route = { seed: Math.imul(p.serial + 1, 0x9e3779b1), x: b.x, z: b.z, turnAt: 0,
        speed: 0, phase: p.serial * 2.399963, stalled: 0 };
      this.routes.set(b, route);
    }
    if (seconds >= route.turnAt || route.stalled >= .4 || Math.hypot(route.x - b.x, route.z - b.z) < .6)
      this.chooseLeg(route, b, seconds, ground, lip);

    ground.steer(b, route.x, route.z);
    const dx = b.goalX - b.x, dz = b.goalZ - b.z;
    const distance = Math.hypot(dx, dz);
    const step = distance > 0 ? Math.min(route.speed * dt, distance) / distance : 0;
    // On open pavement, weave across the heading. Follow narrow passages directly.
    const swerve = b.routing || b.waypoint ? 0 : .45 * Math.sin(seconds * 2.3 + route.phase);
    b.previousX = b.x; b.previousZ = b.z; b.previousY = b.y;
    b.x += (dx - swerve * dz) * step;
    b.z += (dz + swerve * dx) * step;
    contact.wallsAt(b, .22, b.previousX, b.previousZ);
    const radius = Math.hypot(b.x, b.z);
    if (radius < lip && radius > 0) { b.x *= lip / radius; b.z *= lip / radius; }
    ground.slide(b);
    b.stride = Math.hypot(b.x - b.previousX, b.z - b.previousZ);
    route.stalled = b.stride < .3 * dt ? route.stalled + dt : 0;
    b.measureStep(dt);
  }
}
