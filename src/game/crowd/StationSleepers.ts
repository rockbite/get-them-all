import { IslandParking } from './IslandParking';
import { walkerDiameter } from './PavementBodies';
import type { BoatSwim } from './BoatSwim';
import { Vector3, type Camera } from 'three/webgpu';
import { subway, type BoardingPath, type StationPlace } from '../stations/StationLayout';
import type { EntrancePavement } from './EntranceWalk';

export const wakeSeconds = .24;
export interface RestSpot {
  x: number; z: number;
  shore?: { x: number; z: number };
  swim?: BoatSwim;
  streetHeight?: number;
  heightRadius?: number;
  sampledTide?: number;
  sampledRadius?: number;
  flooded?: boolean;
}
interface Reservation<T> { spot: RestSpot; parked?: T }
interface HeldPassenger extends RestSpot { readonly y: number; restSpot?: RestSpot }
const tapRadius = 28; // In the HUD's 390-unit coordinate space.

/** The station holds the same passengers from the start of their exit until they join the street. */
export class StationSleepers<T extends HeldPassenger> {
  readonly groups: T[][];
  readonly parked: T[][];
  parkedCount = 0;
  /** Already claimed and accounted for, but still inside this station's current transport. */
  readonly claimedToExit: number[];
  private readonly reconstructed: { sleeping: number; claimed: number; automated: number }[];
  private readonly occupied = new Map<number, Reservation<T>>();
  private readonly next: { sample: number; local: number }[][];
  private readonly cellSize = walkerDiameter / Math.SQRT2;
  private island?: IslandParking;
  epoch = 0;
  private readonly probe = new Vector3();

  constructor(places: StationPlace[], restoredLoads?: readonly number[],
    private readonly placeForHit?: (person: T) => void,
    private readonly streetRoom: (x:number,z:number)=>boolean = () => true) {
    this.groups = places.map(() => []);
    this.claimedToExit = places.map(() => 0);
    this.reconstructed = places.map((_, i) => ({ sleeping: restoredLoads?.[i] ?? 0, claimed: 0, automated: 0 }));
    this.parked = places.map(() => []);
    this.next = places.map(place => Array.from({ length: place.boardingExits?.length || 1 }, () => ({ sample: 0, local: 0 })));
  }

  dryPlace(place: StationPlace, ground: EntrancePavement, lip: number) {
    if (this.island?.revision !== ground.revision) this.island = new IslandParking(place.ground!,ground.revision);
    return this.island.find(place,ground,lip,this.epoch,this.roomAt,this.streetRoom);
  }

  private forget(spot: RestSpot) {
    this.occupied.delete(this.key(spot.x,spot.z));
    if (!spot.shore) this.island?.vacated(spot);
    else for (const doors of this.next) for (const cursor of doors) cursor.sample = 0;
  }

  private key(x: number, z: number) {
    return Math.floor(x / this.cellSize) * 65536 + Math.floor(z / this.cellSize);
  }

  private readonly roomAt = (x: number, z: number) => {
    const size = this.cellSize, gap = walkerDiameter;
    for (let i = Math.floor((x-gap)/size); i <= Math.floor((x+gap)/size); i++) {
      for (let j = Math.floor((z-gap)/size); j <= Math.floor((z+gap)/size); j++) {
        const other = this.occupied.get(i * 65536 + j)?.spot;
        if (other && (x-other.x)**2 + (z-other.z)**2 < gap*gap) return false;
      }
    }
    return true;
  }

  /** Continue from this passenger's actual landing, leaving the doorway clear for the next one. */
  reserve(place: StationPlace, route: BoardingPath | undefined, ground: EntrancePavement, lip: number): RestSpot | undefined {
    const harbor = place.ground;
    const doors = place.boardingExits;
    const door = route && doors ? Math.max(0, doors.findIndex(d => d.paths.includes(route))) : 0;
    const paths = doors?.[door]?.paths;
    const path = paths?.[Math.floor(paths.length / 2)], exit = place.exit;
    const stairs = subway.spawnZ + subway.halfLength;
    const x = path?.v3.x ?? (exit ? exit.x + exit.acrossZ * stairs : place.center.x);
    const z = path?.v3.z ?? (exit ? exit.z - exit.acrossX * stairs : place.center.z);
    const dx = path ? path.v3.x - path.v2.x : exit?.acrossZ ?? -x;
    const dz = path ? path.v3.z - path.v2.z : exit ? -exit.acrossX : -z;
    const heading = Math.atan2(dz, dx);
    const cursor = this.next[place.index][door];
    // Start at the actual landing, just as other station types do. Consult the whole island
    // before the first water reservation, and again when a dispatch frees dry places.
    let local = !!harbor?.closedEnd && cursor.local < 2000;
    let water = false;
    for (;;) {
      if (harbor?.closedEnd && !local && !water) {
        const dry = this.dryPlace(place,ground,lip);
        if (dry) { this.occupied.set(this.key(dry.x,dry.z),{spot:dry}); return dry; }
        water = true;
      }
      const n = local ? cursor.local++ : cursor.sample++;
      if (local && cursor.local >= 2000) local = false;
      // Sample a growing disc continuously. The hash breaks up rings and spokes, while
      // the spatial index enforces shoulder clearance for both walkers and parked riders.
      let hash = Math.imul(n + 79 * place.index + 17 * door + 1, 0x45d9f3b);
      hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
      const jitter = ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
      const angle = heading + n * 2.39996323 + (jitter - .5) * 1.4;
      const radius = walkerDiameter * (.7 + .28 * Math.sqrt(n) + jitter * .48);
      // A full island can also run out of reachable water. Leave that load on board until space opens.
      if (harbor?.closedEnd && radius > 17+Math.hypot(x-place.center.x,z-place.center.z)) return;
      const px = x + radius * Math.cos(angle), pz = z + radius * Math.sin(angle);
      if (px*px + pz*pz < (lip+.6)**2 || !this.roomAt(px, pz)) continue;
      const spot: RestSpot = { x: px, z: pz };
      if (!harbor || harbor.canWait(px, pz)) {
        if (water || !ground.canStand(px, pz) || !this.streetRoom(px,pz)) continue;
      } else {
        if (!water) continue;
        if (harbor.isDry(px,pz,-.52) || Math.hypot(px-place.center.x,pz-place.center.z) > 16) continue;
        const shore = ground.swimmingShore(place,spot);
        if (!shore) continue;
        spot.swim = ground.swimFromBoat(place, spot, shore);
        if (place.appearance?.model === 'rescue-boat' && !spot.swim) continue;
        spot.shore = shore;
      }
      this.occupied.set(this.key(px, pz), { spot });
      return spot;
    }
  }

  /** Wheel growth moves station art. Keep the reservation unless that ground is now occupied. */
  returnSpot(place: StationPlace, spot: RestSpot, ground: EntrancePavement, lip: number) {
    const { x, z } = spot;
    if (Math.hypot(x, z) >= lip + .6) {
      if (spot.shore) {
        const shore = place.ground && ground.swimmingShore(place, spot);
        if (shore) { spot.shore = shore; return spot; }
      } else if (ground.canStand(x,z) && (!place.ground || place.ground.canWait(x,z))) return spot;
    }
    const key = this.key(x,z);
    if (this.occupied.get(key)?.spot === spot) this.forget(spot);
    const next = this.reserve(place, undefined, ground, lip);
    if (next) return next;
    this.occupied.set(key,{spot});
    return spot;
  }

  park(slot: number, person: T) {
    const spot = person.restSpot!;
    this.occupied.get(this.key(spot.x, spot.z))!.parked = person;
    this.parked[slot].push(person);
    this.parkedCount++;
  }

  /** Keep the seat reserved and tappable while its diverted owner wanders nearby. */
  unpark(slot: number, person: T) {
    const spot = person.restSpot!, parked = this.parked[slot];
    this.occupied.get(this.key(spot.x, spot.z))!.parked = undefined;
    const index = parked.indexOf(person);
    if (index >= 0) { parked.splice(index, 1); this.parkedCount--; }
  }

  nearbyParked(x: number, z: number, radius: number, out: Pick<T[], 'push'>) {
    const reach = Math.min(2, radius), size = this.cellSize;
    for (let gx = Math.floor((x-reach)/size); gx <= Math.floor((x+reach)/size); gx++) {
      for (let gz = Math.floor((z-reach)/size); gz <= Math.floor((z+reach)/size); gz++) {
        const p = this.occupied.get(gx * 65536 + gz)?.parked;
        if (p) out.push(p);
      }
    }
  }

  remove(slot: number, person: T) {
    const spot = person.restSpot!;
    this.forget(spot);
    person.restSpot = undefined;
    const group = this.groups[slot], parked = this.parked[slot];
    group.splice(group.indexOf(person), 1);
    const i = parked.indexOf(person);
    if (i >= 0) { parked.splice(i, 1); this.parkedCount--; }
    if (!group.length) {
      for (const cursor of this.next[slot]) { cursor.sample = cursor.local = 0; }
    }
  }

  /** Saved resting riders can finish emerging after a tap or through ordinary automated dispatch. */
  takeReconstructed(slot: number, batch?: 'sleeping' | 'claimed') {
    const source = batch ?? 'automated', loads = this.reconstructed[slot];
    if (!loads[source]) return false;
    loads[source]--;
    return true;
  }

  release(slot: number, wake: (person: T, spot: RestSpot) => void, automated = false) {
    const loads = this.reconstructed[slot];
    loads[automated ? 'automated' : 'claimed'] += loads.sleeping;
    loads.sleeping = 0;
    const members = this.groups[slot], count = members.length;
    for (const person of members) {
      const spot = person.restSpot!;
      this.forget(spot);
      person.restSpot = undefined;
      wake(person, spot);
    }
    this.parkedCount -= this.parked[slot].length;
    this.parked[slot].length = members.length = 0;
    for (const cursor of this.next[slot]) { cursor.sample = cursor.local = 0; }
    return count;
  }

  hit(x: number, y: number, height: number, camera: Camera, offsetX: number, offsetZ: number) {
    let best = tapRadius * tapRadius, slot: number | undefined;
    for (let i = 0; i < this.groups.length; i++) for (const p of this.groups[i]) {
      this.placeForHit?.(p);
      const point = this.probe.set(p.x + offsetX, p.y + .65, p.z + offsetZ).project(camera);
      const distance = ((x - point.x / 2) * 390) ** 2 + ((y + point.y / 2) * height) ** 2;
      if (distance < best) { best = distance; slot = i; }
    }
    return slot;
  }
}
