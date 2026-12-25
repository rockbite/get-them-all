import type { PassengerFare } from '../economy/PassengerFares';
import { ManagerClearance } from '../managers/ManagerClearance';
import { Vector3 } from 'three/webgpu';
import { ENTRY_ANGLE, gateAxis, wrapAngle } from '../gate/GateContact';
import { entryPressureDepth } from '../crowd/walkingPace';
import type { StationPlace } from './StationLayout';

const sectorCount = 24, spacing = .61;
interface Sector { free: PlazaSpot[]; row: number; column: number }

/** Reserved while walking across the plaza, occupied while waiting, then released at the wheel. */
export interface PlazaSpot {
  fare?: PassengerFare;
  sector: number; x: number; z: number; distance: number; radiusAtBirth: number;
  station: number; toOpening: number; arrived: number; heapIndex: number;
  cellX: number; cellZ: number; worldX: number; worldZ: number;
}

/** Free pavement around the street side of the circular door. All stations share the
 * same spots. An arrival walks all the way to its spot before it becomes occupied. */
export class StandingPlaza {
  readonly occupied: PlazaSpot[] = [];
  readonly managers = new ManagerClearance();
  private readonly probe = new Vector3();
  nearbyWalkers = 0;
  private readonly sectors: Sector[] = Array.from({length: sectorCount}, () => ({free: [], row: 0, column: 0}));
  private sequence = 0;
  private readonly cells = new Map<number, PlazaSpot[]>();
  private readonly vacancies: PlazaSpot[] = [];
  private radius = 3;
  private halfGap = .55;
  wallAngle = 27 * Math.PI / 180;
  wallOffset = .54;

  constructor(private readonly places: StationPlace[]) {}

  distanceToOpening(spot: PlazaSpot) {
    const r = spot.distance + this.radius - spot.radiusAtBirth;
    const offset = Math.max(0, Math.abs(wrapAngle(Math.atan2(spot.z, spot.x) - ENTRY_ANGLE)) - this.halfGap);
    // Beyond the tangent, walk around the rim to the nearest end of the usable opening.
    const tangent = Math.acos(Math.min(1, this.radius / r));
    if (offset > tangent) return Math.sqrt(r*r - this.radius*this.radius) + this.radius * (offset-tangent);
    return Math.sqrt((r-this.radius)**2 + 2*r*this.radius*(1-Math.cos(offset)));
  }

  setOpening(radius: number, halfGap: number) {
    if (radius === this.radius && halfGap === this.halfGap) return;
    this.radius = radius; this.halfGap = halfGap;
    this.reindex();
  }

  setManagerCenters(centers: ManagerClearance['centers']) {
    this.managers.centers = centers;
    this.reindex();
  }

  private reindex() {
    this.cells.clear();
    for (const spot of this.occupied) {
      spot.toOpening = this.distanceToOpening(spot);
      this.indexSpot(spot);
    }
    for (let i = (this.occupied.length >> 1) - 1; i >= 0; i--) this.siftDown(i, this.occupied[i]);
  }

  private ahead(a: PlazaSpot, b: PlazaSpot) {
    return a.toOpening < b.toOpening || (a.toOpening === b.toOpening && a.arrived < b.arrived);
  }

  private siftDown(i: number, spot: PlazaSpot) {
    const heap = this.occupied;
    for (let child = 2*i+1; child < heap.length; child = 2*i+1) {
      if (child + 1 < heap.length && this.ahead(heap[child+1], heap[child])) child++;
      if (!this.ahead(heap[child], spot)) break;
      heap[i] = heap[child]; heap[i].heapIndex = i; i = child;
    }
    heap[i] = spot; spot.heapIndex = i;
  }

  private nextSpot(sector: number, radius: number) {
    const bank = this.sectors[sector];
    while (bank.free.length) {
      const spot = bank.free[bank.free.length-1];
      const scale = 1 + (radius - spot.radiusAtBirth) / spot.distance;
      if (!this.managers.contains(spot.x * scale, spot.z * scale)) return spot;
      bank.free.pop();
    }
    for (;;) {
      const row = bank.row, r = radius + .95 + row * spacing * .87;
      const halfArc = Math.acos(Math.min(.95, (this.wallOffset * Math.cos(this.wallAngle) + .65) / r));
      const width = halfArc * 2 / sectorCount;
      const columns = Math.max(1, Math.round(width * r / spacing));
      const col = bank.column++;
      if (bank.column >= columns) { bank.row++; bank.column = 0; }
      let hash = Math.imul(1+row, 73856093) ^ Math.imul(sector+1, 19349663) ^ Math.imul(col+1, 83492791);
      hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
      const jitter = (hash >>> 0) / 4294967296;
      const angle = this.wallAngle + Math.PI/2 - halfArc + width * (sector + (col + .17 + jitter*.66) / columns);
      const distance = r + (((hash >>> 8) & 255)/255 - .5) * .35;
      const x = distance * Math.cos(angle), z = distance * Math.sin(angle);
      if (this.managers.contains(x, z) || this.places.some(place => place.hit(x,z,.25))) continue;
      const spot: PlazaSpot = {sector,x,z,distance,radiusAtBirth:radius,station:-1,toOpening:0,arrived:0,heapIndex:-1,cellX:0,cellZ:0,worldX:x,worldZ:z};
      bank.free.push(spot);
      return spot;
    }
  }

  reserve(u: number, fromX: number, fromZ: number, radius: number) {
    const chosen = u * (sectorCount - 1);
    const fromDepth = fromX * gateAxis.x + fromZ * gateAxis.z;
    let best: Sector | undefined, lowestCost = Infinity;
    for (let sector = 0; sector < sectorCount; sector++) {
      const spot = this.nextSpot(sector, radius);
      const depth = spot.x * gateAxis.x + spot.z * gateAxis.z;
      if (depth > fromDepth + .15) continue;
      // Favour open ground close to the wheel. The preferred angle spreads a wave,
      // and walking distance keeps a passenger near their own side when space permits.
      const walk = Math.hypot(spot.x-fromX, spot.z-fromZ);
      const cost = spot.distance + .65 * Math.abs(sector - chosen) + .32 * walk;
      if (cost < lowestCost) { best = this.sectors[sector]; lowestCost = cost; }
    }
    return best?.free.pop();
  }

  point(spot: PlazaSpot, radius: number, out: Vector3) {
    const scale = 1 + (radius - spot.radiusAtBirth) / spot.distance;
    out.set(spot.x * scale, 0, spot.z * scale);
    this.managers.detour(out, 0, 0, 0, 0);
    return out;
  }

  private indexSpot(spot: PlazaSpot) {
    const point = this.point(spot, this.radius, this.probe);
    spot.worldX = point.x; spot.worldZ = point.z;
    spot.cellX = Math.floor(spot.worldX); spot.cellZ = Math.floor(spot.worldZ);
    const key = spot.cellX * 65536 + spot.cellZ;
    const cell = this.cells.get(key);
    if (cell) cell.push(spot);
    else this.cells.set(key, [spot]);
  }

  enter(station: number, spot: PlazaSpot) {
    if (spot.distance - spot.radiusAtBirth < entryPressureDepth) this.nearbyWalkers++;
    spot.station = station;
    spot.arrived = this.sequence++;
    spot.toOpening = this.distanceToOpening(spot);
    this.indexSpot(spot);
    this.occupied.push(spot);
    this.siftUp(this.occupied.length-1, spot);
  }

  private siftUp(i: number, spot: PlazaSpot) {
    const heap = this.occupied;
    while (i > 0) {
      const parent = (i-1) >> 1;
      if (!this.ahead(spot, heap[parent])) break;
      heap[i] = heap[parent]; heap[i].heapIndex = i; i = parent;
    }
    heap[i] = spot; spot.heapIndex = i;
  }

  leave(spot: PlazaSpot, leaveGap = true) {
    if (spot.distance - spot.radiusAtBirth < entryPressureDepth) this.nearbyWalkers--;
    const key = spot.cellX * 65536 + spot.cellZ;
    const cell = this.cells.get(key)!;
    cell.splice(cell.indexOf(spot), 1);
    if (!cell.length) this.cells.delete(key);
    const i = spot.heapIndex, tail = this.occupied.pop()!;
    if (i < this.occupied.length) {
      if (i && this.ahead(tail, this.occupied[(i-1) >> 1])) this.siftUp(i, tail);
      else this.siftDown(i, tail);
    }
    spot.heapIndex = -1;
    if (leaveGap) this.vacancies.push(spot);
    return spot;
  }

  leaveNearest() { return this.leave(this.occupied[0]); }

  /** An opening in a packed crowd goes to a person immediately behind it. Their
   * own place becomes the next gap. A station can reserve the gap at the rear. */
  fillGaps(move: (from: PlazaSpot, to: PlazaSpot) => void) {
    const current = this.vacancies.length;
    for (let n = 0; n < current; n++) {
      const to = this.vacancies[n];
      let best: PlazaSpot | undefined, bestSquared = 1.15 ** 2;
      for (let x = to.cellX-2; x <= to.cellX+2; x++) for (let z = to.cellZ-2; z <= to.cellZ+2; z++) {
        const cell = this.cells.get(x*65536+z);
        if (!cell) continue;
        for (const from of cell) {
          if (from.toOpening < to.toOpening + .12) continue;
          const squared = (to.worldX-from.worldX)**2 + (to.worldZ-from.worldZ)**2;
          if (squared < bestSquared) { best = from; bestSquared = squared; }
        }
      }
      if (best) move(this.leave(best), to);
      else this.release(to);
    }
    this.vacancies.splice(0, current);
  }

  /** Locate a standing person a step is about to intersect. Only inspect cells
   * touched by a walker's shoulders; the entire plaza can contain tens of thousands. */
  contact(x: number, z: number, clearance: number) {
    let closest: PlazaSpot | undefined, limit = clearance * clearance;
    for (let cx = Math.floor(x-clearance); cx <= Math.floor(x+clearance); cx++) {
      for (let cz = Math.floor(z-clearance); cz <= Math.floor(z+clearance); cz++) {
        const cell = this.cells.get(cx * 65536 + cz);
        if (!cell) continue;
        for (const spot of cell) {
          const d = (spot.worldX-x)**2 + (spot.worldZ-z)**2;
          if (d < limit) { closest = spot; limit = d; }
        }
      }
    }
    return closest;
  }

  release(spot: PlazaSpot) {
    // Reuse the closest vacancy first, even when several parties leave together.
    const free = this.sectors[spot.sector].free;
    let i = free.length;
    while (i > 0 && free[i-1].distance < spot.distance) i--;
    free.splice(i, 0, spot);
  }
}
