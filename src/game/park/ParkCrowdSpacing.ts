import { parkLayout } from './ParkCatalog';
import type { ParkVisitor } from './ParkTypes';
import type { ParkNavigation } from './ParkNavigation';

/** Retained spatial hash for nearby ground visitors; no pairwise population scan. */
export class ParkCrowdSpacing {
  private heads = new Int32Array(0);
  private links = new Int32Array(0);
  private cellsX = new Int32Array(0);
  private cellsZ = new Int32Array(0);
  private mask = 0;
  private neighbors = new Int32Array(0);
  x = 0;
  z = 0;

  resize(count: number) {
    if (count <= this.links.length) return;
    let capacity = 32;
    while (capacity < count * 4) capacity *= 2;
    this.heads = new Int32Array(capacity); this.mask = capacity - 1;
    this.links = new Int32Array(count); this.cellsX = new Int32Array(count); this.cellsZ = new Int32Array(count);
    this.neighbors = new Int32Array(count);
  }

  rebuild(visitors: readonly ParkVisitor[]) {
    this.heads.fill(-1);
    for (let i = 0; i < visitors.length; i++) {
      const v = visitors[i];
      if (v.phase === 'riding' || v.y > .5) { this.links[i] = -1; continue; }
      const x = Math.floor(v.x), z = Math.floor(v.z), hash = this.hash(x, z);
      this.cellsX[i] = x; this.cellsZ[i] = z;
      this.links[i] = this.heads[hash]; this.heads[hash] = i;
    }
  }

  private hash(x: number, z: number) { return (Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) & this.mask; }

  constrain(v: ParkVisitor, x: number, z: number, visitors: readonly ParkVisitor[], navigation: ParkNavigation, remaining: number) {
    this.x = x; this.z = z;
    if (v.y > .5 || v.squeeze > 0 && navigation.canStep(v.x, v.z, x, z)) return;
    const cellX = Math.floor(x), cellZ = Math.floor(z), diameter = parkLayout.visitorRadius * 2;
    let neighborCount = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const cx = cellX + dx, cz = cellZ + dz;
      let index = this.heads[this.hash(cx, cz)];
      while (index >= 0) {
        const other = visitors[index];
        if (index !== v.id && this.cellsX[index] === cx && this.cellsZ[index] === cz && Math.abs(other.y - v.y) < .35) {
          this.neighbors[neighborCount++] = index;
        }
        index = this.links[index];
      }
    }
    if (!neighborCount) return;
    const dx = x - v.x, dz = z - v.z, step = Math.hypot(dx, dz);
    if (step < .00001) return;
    const desired = Math.atan2(dz, dx), look = Math.min(remaining, Math.max(step, .58));
    const avoidSolids = v.phase === 'queue' || v.phase === 'gateQueue' || v.phase === 'returning' || v.phase === 'gateExit'
      || v.phase === 'boarding' && v.boardingStage === 0;
    let bestScore = -Infinity, bestX = v.x, bestZ = v.z;
    for (let choice = 0; choice < 25; choice++) {
      const offset = choice === 0 ? 0 : Math.ceil(choice / 2) * Math.PI / 8 * (choice % 2 ? 1 : -1);
      // Include world-aligned aisle directions; relative-angle samples alone can miss a narrow clear aisle.
      const angle = choice < 17 ? desired + offset : (choice - 17) * Math.PI / 4;
      const ux = Math.cos(angle), uz = Math.sin(angle);
      const tx = v.x + ux * look, tz = v.z + uz * look;
      if (avoidSolids && !navigation.canStep(v.x, v.z, tx, tz)) continue;
      let clearance = Infinity;
      for (let n = 0; n < neighborCount; n++) {
        const other = visitors[this.neighbors[n]], ox = other.x - v.x, oz = other.z - v.z;
        const along = Math.max(0, Math.min(look, ox * ux + oz * uz));
        const distance = Math.hypot(ox - ux * along, oz - uz * along);
        clearance = Math.min(clearance, distance);
      }
      const penalty = Math.max(0, diameter + .012 - clearance) * 30;
      const score = Math.cos(angle - desired) - penalty - choice * .00001;
      if (score > bestScore) { bestScore = score; bestX = v.x + ux * step; bestZ = v.z + uz * step; }
      if (choice === 0 && penalty === 0) break;
    }
    this.x = bestX; this.z = bestZ;
    for (let n = 0; n < neighborCount; n++) {
      const other = visitors[this.neighbors[n]], ox = this.x - other.x, oz = this.z - other.z;
      const distance = Math.hypot(ox, oz);
      if (distance > .0001 && distance < diameter) {
        const tx = this.x + ox / distance * (diameter - distance), tz = this.z + oz / distance * (diameter - distance);
        if (!avoidSolids || navigation.canStep(this.x, this.z, tx, tz)) { this.x = tx; this.z = tz; }
      }
    }
  }
}
