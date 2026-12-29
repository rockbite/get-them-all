import { parkAttractions, parkLayout } from './ParkCatalog';
import type { ParkDivider, ParkWall } from './ParkGate';

const gateClearance = parkLayout.gateRadius + .36;
const gateWaypoints = 12;
const graphSize = (parkAttractions.length + 3) * 4 + 2 + gateWaypoints;

/** Tiny retained visibility graph: route plans allocate nothing and never cut through attraction slots. */
export class ParkNavigation {
  private readonly boxes: number[] = [];
  private readonly nodes = new Float64Array(graphSize * 2);
  private readonly distance = new Float64Array(graphSize);
  private readonly previous = new Int16Array(this.distance.length);
  private readonly visited = new Uint8Array(this.distance.length);
  private readonly reverse = new Int16Array(this.distance.length);
  private count = 0;
  private slotBoxEnd = 0;
  outboundX = 0;
  returnZ = -3;

  constructor(readonly divider: Readonly<ParkDivider>, private readonly rightWall: Readonly<ParkWall>) { this.rebuild([]); }

  rebuild(operational: readonly number[]) {
    this.boxes.length = 0;
    const margin = parkLayout.visitorRadius + .12;
    const upcoming = parkAttractions.find(a => !operational.includes(a.id))?.id;
    for (let i = 0; i < parkAttractions.length; i++) {
      const a = parkAttractions[i], p = a.position, f = a.footprint;
      if (!operational.includes(a.id) && a.id !== upcoming) continue;
      this.boxes.push(p.x - f.width / 2 - margin, p.z - f.depth / 2 - margin,
        p.x + f.width / 2 + margin, p.z + f.depth / 2 + margin);
    }
    this.slotBoxEnd = this.boxes.length;
    this.outboundX = (Math.max(...parkAttractions.map(a => a.position.x + a.footprint.width / 2)) + this.divider.x) / 2;
    const last = operational.length ? parkAttractions[operational[operational.length - 1] - 1] : parkAttractions[0];
    const lastTop = last.position.z - last.footprint.depth / 2;
    const next = parkAttractions[last.id];
    // Put the crossover in the free gap, including when the next plot is still locked.
    // A fixed offset could run straight through that next attraction's reserved footprint.
    this.returnZ = next ? Math.max(lastTop - 1.2,
      (lastTop + next.position.z + next.footprint.depth / 2) / 2) : lastTop - 1.2;
    // The separator leaves a wide crossover; both native facade arms remain physical.
    const clearance = this.divider.thickness / 2 + parkLayout.visitorRadius + .03;
    this.boxes.push(this.divider.x - clearance, this.returnZ + .7,
      this.divider.x + clearance, this.divider.endZ);
    this.boxes.push(this.divider.x - clearance, Math.min(this.divider.endZ, this.divider.jointZ) - clearance,
      this.divider.jointX + clearance, Math.max(this.divider.endZ, this.divider.jointZ) + clearance);
    const wall = this.rightWall, padding = wall.thickness / 2 + parkLayout.visitorRadius + .03;
    this.boxes.push(Math.min(wall.x, wall.endX) - padding, Math.min(wall.z, wall.endZ) - padding,
      Math.max(wall.x, wall.endX) + padding, Math.max(wall.z, wall.endZ) + padding);
    this.count = 2;
    for (let i = 0; i < this.boxes.length; i += 4) {
      const x0 = this.boxes[i] - .05, z0 = this.boxes[i + 1] - .05;
      const x1 = this.boxes[i + 2] + .05, z1 = this.boxes[i + 3] + .05;
      this.node(this.count++, x0, z0); this.node(this.count++, x1, z0);
      this.node(this.count++, x1, z1); this.node(this.count++, x0, z1);
    }
    // Ordinary park walkers route around the door. Only DoorTraffic owns passage through it.
    const radius = (gateClearance + .05) / Math.cos(Math.PI / gateWaypoints);
    for (let i = 0; i < gateWaypoints; i++) {
      const angle = i * Math.PI * 2 / gateWaypoints;
      this.node(this.count++, parkLayout.gate.x + Math.cos(angle) * radius,
        parkLayout.gate.z + Math.sin(angle) * radius);
    }
  }

  private node(index: number, x: number, z: number) { this.nodes[index * 2] = x; this.nodes[index * 2 + 1] = z; }

  canConnect(x: number, z: number, tx: number, tz: number) { return this.clear(x, z, tx, tz, false); }

  private clear(x: number, z: number, tx: number, tz: number, allowSlotExit = true) {
    const dx = tx - x, dz = tz - z, lengthSq = dx * dx + dz * dz;
    const projection = lengthSq ? Math.max(0, Math.min(1,
      ((parkLayout.gate.x - x) * dx + (parkLayout.gate.z - z) * dz) / lengthSq)) : 0;
    if (Math.hypot(x - parkLayout.gate.x, z - parkLayout.gate.z) >= gateClearance
      && Math.hypot(x + projection * dx - parkLayout.gate.x, z + projection * dz - parkLayout.gate.z) < gateClearance)
      return false;
    for (let i = 0; i < this.boxes.length; i += 4) {
      const x0 = this.boxes[i], z0 = this.boxes[i + 1], x1 = this.boxes[i + 2], z1 = this.boxes[i + 3];
      // Let an existing visitor escape padding, and reach on-slot ride entries. A target
      // inside wall padding must never make that wall traversable to the visibility graph.
      if (allowSlotExit && (x > x0 && x < x1 && z > z0 && z < z1
        || i < this.slotBoxEnd && tx > x0 && tx < x1 && tz > z0 && tz < z1)) continue;
      let lo = 0, hi = 1;
      const dx = tx - x, dz = tz - z;
      if (Math.abs(dx) < 1e-8) { if (x <= x0 || x >= x1) continue; }
      else { const a = (x0 - x) / dx, b = (x1 - x) / dx; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); }
      if (Math.abs(dz) < 1e-8) { if (z <= z0 || z >= z1) continue; }
      else { const a = (z0 - z) / dz, b = (z1 - z) / dz; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); }
      if (lo < hi && hi > .0001 && lo < .9999) return false;
    }
    return true;
  }

  canStep(x: number, z: number, tx: number, tz: number) {
    if (Math.hypot(x - parkLayout.gate.x, z - parkLayout.gate.z) >= gateClearance
      && Math.hypot(tx - parkLayout.gate.x, tz - parkLayout.gate.z) < gateClearance) return false;
    for (let i = 0; i < this.boxes.length; i += 4) {
      const x0 = this.boxes[i], z0 = this.boxes[i + 1], x1 = this.boxes[i + 2], z1 = this.boxes[i + 3];
      const inside = x > x0 && x < x1 && z > z0 && z < z1;
      if (!inside && tx > x0 && tx < x1 && tz > z0 && tz < z1) return false;
    }
    return true;
  }

  /** Writes waypoint x/z pairs into the visitor's retained buffer, omitting its starting point. */
  planReturn(x: number, z: number, out: Float64Array) {
    if (x >= this.divider.x || z <= this.returnZ) return this.plan(x, z, parkLayout.returnX, this.returnZ, out);
    // Join the aisle beside the rides, walk to the far end, then cross to the gate lane.
    let count = this.plan(x, z, this.outboundX, z, out);
    out[count * 2] = this.outboundX; out[count * 2 + 1] = this.returnZ; count++;
    out[count * 2] = parkLayout.returnX; out[count * 2 + 1] = this.returnZ; count++;
    return count;
  }

  /** Writes waypoint x/z pairs into the visitor's retained buffer, omitting its starting point. */
  plan(x: number, z: number, tx: number, tz: number, out: Float64Array) {
    if (this.clear(x, z, tx, tz)) { out[0] = tx; out[1] = tz; return 1; }
    this.node(0, x, z); this.node(1, tx, tz);
    this.distance.fill(Infinity); this.previous.fill(-1); this.visited.fill(0);
    this.distance[0] = 0;
    for (let iteration = 0; iteration < this.count; iteration++) {
      let best = -1, distance = Infinity;
      for (let n = 0; n < this.count; n++) if (!this.visited[n] && this.distance[n] < distance) {
        distance = this.distance[n]; best = n;
      }
      if (best < 0 || best === 1) break;
      this.visited[best] = 1;
      const bx = this.nodes[best * 2], bz = this.nodes[best * 2 + 1];
      for (let n = 1; n < this.count; n++) {
        if (this.visited[n]) continue;
        const nx = this.nodes[n * 2], nz = this.nodes[n * 2 + 1];
        const candidate = distance + Math.hypot(nx - bx, nz - bz);
        if (candidate >= this.distance[n] || !this.clear(bx, bz, nx, nz)) continue;
        this.distance[n] = candidate; this.previous[n] = best;
      }
    }
    if (!Number.isFinite(this.distance[1])) throw Error('Park route cannot reach configured entry or queue');
    let length = 0, node = 1;
    while (node !== 0 && node >= 0) { this.reverse[length++] = node; node = this.previous[node]; }
    for (let i = 0; i < length; i++) {
      node = this.reverse[length - 1 - i]; out[i * 2] = this.nodes[node * 2]; out[i * 2 + 1] = this.nodes[node * 2 + 1];
    }
    return length;
  }
}
