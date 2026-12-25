import { gateAxis } from '../gate/GateContact';
import type { HarborGround } from '../layouts/HarborGround';
import type { StationPlace } from '../stations/StationLayout';
import type { EntrancePavement } from './EntranceWalk';
import { walkerDiameter } from './PavementBodies';

type Point = {x: number; z: number};
type Patch = {side: number; depth: number; cursor: number; blocked: Point[]; released?: Set<Point>; checked: number};
const size = 3, steps = 24, samples = steps*steps;
const key = (x: number, z: number) => x*65536+z;

/** Try real standing places over the entire island, starting at the arriving boat.
 * Each patch exhausts its probes once. A vacated reservation reopens only the patches it touched. */
export class IslandParking {
  private readonly patches = new Map<number, Patch>();
  private readonly orders = new Map<StationPlace, Patch[]>();
  private fullAt = -1;

  constructor(private readonly harbor: HarborGround, readonly revision: number) {
    const rows = harbor.spec.shore;
    for (let i=1; i<rows.length; i++) {
      const a = rows[i-1], b = rows[i];
      if (b.depth < 0) continue;
      const start = Math.floor(Math.min(harbor.bank(a,'left'),harbor.bank(b,'left'))/size);
      const end = Math.floor(Math.max(harbor.bank(a,'right'),harbor.bank(b,'right'))/size);
      for (let d=Math.max(0,Math.floor(a.depth/size)); d<=Math.floor(b.depth/size); d++) {
        for (let s=start; s<=end; s++) this.patches.set(key(s,d), {side:s,depth:d,cursor:0,blocked:[],checked:-1});
      }
    }
  }

  vacated(spot: Point) {
    const side = spot.x*gateAxis.z-spot.z*gateAxis.x;
    const depth = spot.x*gateAxis.x+spot.z*gateAxis.z-this.harbor.radius;
    for (let s=Math.floor((side-walkerDiameter)/size); s<=Math.floor((side+walkerDiameter)/size); s++) {
      for (let d=Math.floor((depth-walkerDiameter)/size); d<=Math.floor((depth+walkerDiameter)/size); d++) {
        const patch = this.patches.get(key(s,d));
        if (patch) { patch.cursor=0; patch.blocked.length=0; patch.checked=-1; }
      }
    }
    // A released spot may have come from the continuous search around the landing.
    // Its exact center still fits even if all nearby probes brush an adjacent shoulder.
    const home = this.patches.get(key(Math.floor(side/size),Math.floor(depth/size)));
    if (home) (home.released ??= new Set()).add(spot);
    this.fullAt = -1;
  }

  find(place: StationPlace, ground: EntrancePavement, lip: number, epoch: number,
    room: (x:number,z:number)=>boolean, streetRoom: (x:number,z:number)=>boolean) {
    if (this.fullAt === epoch) return;
    let patches = this.orders.get(place);
    if (!patches) {
      const {x,z} = place.center;
      const side = x*gateAxis.z-z*gateAxis.x, depth = x*gateAxis.x+z*gateAxis.z-this.harbor.radius;
      const distance = (patch: Patch) => ((patch.side+.5)*size-side)**2+((patch.depth+.5)*size-depth)**2;
      patches = [...this.patches.values()].sort((a,b)=>distance(a)-distance(b));
      this.orders.set(place,patches);
    }
    for (const patch of patches) {
      // Walkers can move out of the way. Recheck only the probes they blocked on the last pass.
      if (patch.checked !== epoch) {
        if (patch.released) for (const p of patch.released) {
          if (!room(p.x,p.z) || !this.harbor.canWait(p.x,p.z) || !ground.canStand(p.x,p.z) ||
              p.x*p.x+p.z*p.z < (lip+.6)**2) patch.released.delete(p);
          else if (streetRoom(p.x,p.z)) return p;
        }
        for (let i=patch.blocked.length-1; i>=0; i--) {
          const p = patch.blocked[i];
          if (room(p.x,p.z)) {
            if (streetRoom(p.x,p.z)) return p;
            continue;
          }
          patch.blocked[i] = patch.blocked[patch.blocked.length-1]; patch.blocked.pop();
        }
        patch.checked = epoch;
      }
      const seed = Math.imul(patch.side,73856093)^Math.imul(patch.depth,19349663);
      while (patch.cursor < samples) {
        const n = ((seed>>>0) + patch.cursor++*229) % samples;
        const h = Math.imul((n+seed) ^ 0x9e3779b9, 0x45d9f3b);
        const u = (n%steps + ((h>>>16)+.5)/65536)/steps;
        const v = (Math.floor(n/steps) + ((h&65535)+.5)/65536)/steps;
        const p = this.harbor.point((patch.side+u)*size,(patch.depth+v)*size);
        if (p.x*p.x+p.z*p.z < (lip+.6)**2 || !this.harbor.canWait(p.x,p.z) ||
            !room(p.x,p.z) || !ground.canStand(p.x,p.z)) continue;
        if (!streetRoom(p.x,p.z)) { patch.blocked.push(p); continue; }
        // A dry-space query for a moving arrival only peeks. The next reservation can still take it.
        patch.cursor--;
        return p;
      }
    }
    this.fullAt = epoch;
  }
}
