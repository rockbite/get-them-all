import type { Box3, Object3D } from 'three/webgpu';

interface Lane {
  stop: Object3D;
  x: number; z: number; axisX: number; axisZ: number;
  back: number; front: number; halfWidth: number;
}
type Pose = { [key: string]: number };
const bodyLength = 2.35, bodyWidth = .68;
// A hip position outside this envelope has room to turn through any heading.
const planningMargin = Math.hypot(bodyLength, bodyWidth) + .03;
const cornerGap = .08;
interface Point { x: number; z: number }
interface Corner extends Point { edges: number[]; cost: number; visited: boolean }

// Slab intersection for a segment and an oriented lane expressed in station coordinates.
function entry(u: number, v: number, endU: number, endV: number, back: number, front: number, width: number) {
  const du = endU - u, dv = endV - v;
  const a = Math.abs(du) < 1e-8, b = Math.abs(dv) < 1e-8;
  if ((a && (u <= back || u >= front)) || (b && Math.abs(v) >= width)) return Infinity;
  const u0 = a ? -Infinity : ((du > 0 ? back : front) - u) / du;
  const u1 = a ? Infinity : ((du > 0 ? front : back) - u) / du;
  const v0 = b ? -Infinity : ((dv > 0 ? -width : width) - v) / dv;
  const v1 = b ? Infinity : ((dv > 0 ? width : -width) - v) / dv;
  const start = Math.max(0, u0, v0);
  return start < Math.min(1, u1, v1) ? start : Infinity;
}

export class DinosaurStreets {
  private readonly lanes: Lane[] = [];
  private readonly corners: Corner[] = [];
  private dirty = true;
  private readonly goal = { x: 0, z: 0 };
  readonly target = { x: 0, z: 0 };
  finalLeg = true;

  // Reserve each parked vehicle plus the ground it sweeps straight out and back.
  addStation(stop: Object3D, box: Box3, parkedX: number, travel: number) {
    stop.updateWorldMatrix(true, false);
    const m = stop.matrixWorld.elements, scale = Math.hypot(m[0], m[2]);
    this.dirty = true;
    for (let i = 0; i < 4; i++) this.corners.push({ x: 0, z: 0, edges: [], cost: Infinity, visited: false });
    this.lanes.push({ stop, x: m[12], z: m[14], axisX: m[0]/scale, axisZ: m[2]/scale,
      back: (parkedX + box.min.x - travel) * scale, front: (parkedX + box.max.x) * scale,
      halfWidth: Math.max(-box.min.z, box.max.z) * Math.hypot(m[8], m[10]) });
  }

  refresh() {
    // The host shifts every bay as the wheel grows. Its service orientation stays fixed.
    for (const lane of this.lanes) {
      lane.stop.updateWorldMatrix(true, false);
      const m = lane.stop.matrixWorld.elements;
      if (m[12] !== lane.x || m[14] !== lane.z) this.dirty = true;
      lane.x = m[12];
      lane.z = m[14];
    }
  }

  private clear(x: number, z: number, endX: number, endZ: number) {
    for (const {x: cx, z: cz, axisX: ax, axisZ: az, front, back, halfWidth} of this.lanes) {
      const u = (x-cx)*ax + (z-cz)*az, v = (z-cz)*ax - (x-cx)*az;
      const endU = (endX-cx)*ax + (endZ-cz)*az, endV = (endZ-cz)*ax - (endX-cx)*az;
      if (entry(u, v, endU, endV, back-planningMargin, front+planningMargin, halfWidth+planningMargin) < Infinity)
        return false;
    }
    return true;
  }

  canTurnAt(x: number, z: number) {
    return this.clear(x,z,x,z);
  }

  // Parked traffic and wheel upgrades move infrequently. Keep the visibility graph until a stop moves.
  private rebuild() {
    let i = 0;
    for (const lane of this.lanes) {
      for (const u of [lane.back-planningMargin-cornerGap, lane.front+planningMargin+cornerGap])
        for (const v of [-1,1]) {
          const corner = this.corners[i++], side = v*(lane.halfWidth+planningMargin+cornerGap);
          corner.x = lane.x + lane.axisX*u - lane.axisZ*side;
          corner.z = lane.z + lane.axisZ*u + lane.axisX*side;
          corner.edges.length = 0;
        }
    }
    for (let i = 0; i < this.corners.length; i++) {
      const a = this.corners[i];
      for (let j = 0; j < i; j++) {
        const b = this.corners[j];
        if (this.clear(a.x,a.z,b.x,b.z)) { a.edges.push(j); b.edges.push(i); }
      }
    }
    this.dirty = false;
  }

  // Inside two overlapping turning margins, the nearest open edge can be across a car.
  // Test the whole exit with the dinosaur facing along it. A body already in a margin
  // can leave on its current side, but cannot cross the lane to reach the opposite edge.
  private canExit(x: number, z: number, endX: number, endZ: number) {
    const dx = endX - x, dz = endZ - z, length = Math.hypot(dx, dz);
    if (length < 1e-6) return false;
    for (const lane of this.lanes) {
      const { axisX: ax, axisZ: az, front, back, halfWidth } = lane;
      const u = (x-lane.x)*ax + (z-lane.z)*az, v = (z-lane.z)*ax - (x-lane.x)*az;
      const du = dx*ax + dz*az, dv = dz*ax - dx*az;
      const along = Math.abs(du) / length, across = Math.abs(dv) / length;
      const nose = along*bodyLength + across*bodyWidth, side = across*bodyLength + along*bodyWidth;
      if (entry(u, v, u+du, v+dv, back-nose, front+nose, halfWidth+side) === Infinity) continue;
      if ((u > front && du >= -1e-8) || (u < back && du <= 1e-8) ||
          (Math.abs(v) > halfWidth && v*dv >= -1e-8)) continue;
      return false;
    }
    return true;
  }

  // Place an obstructed patrol goal (or a hip restored against a car) on the nearest open edge.
  private accessible(x: number, z: number, out: Point, escaping = false) {
    out.x = x; out.z = z;
    if (this.clear(x,z,x,z)) return;
    let best = Infinity;
    const consider = (cx: number, cz: number) => {
      const distance = (cx-x)**2 + (cz-z)**2;
      if (distance < best && this.clear(cx,cz,cx,cz) && (!escaping || this.canExit(x,z,cx,cz))) {
        best = distance; out.x = cx; out.z = cz;
      }
    };
    for (const lane of this.lanes) {
      const {axisX: ax, axisZ: az} = lane;
      const u = (x-lane.x)*ax + (z-lane.z)*az, v = (z-lane.z)*ax - (x-lane.x)*az;
      const back = lane.back-planningMargin-cornerGap, front = lane.front+planningMargin+cornerGap;
      const width = lane.halfWidth+planningMargin+cornerGap;
      const du = Math.min(front,Math.max(back,u)), dv = Math.min(width,Math.max(-width,v));
      consider(lane.x+ax*du-az*width, lane.z+az*du+ax*width);
      consider(lane.x+ax*du+az*width, lane.z+az*du-ax*width);
      consider(lane.x+ax*front-az*dv, lane.z+az*front+ax*dv);
      consider(lane.x+ax*back-az*dv, lane.z+az*back+ax*dv);
    }
  }

  route(x: number, z: number, goalX: number, goalZ: number) {
    const out = this.target;
    this.finalLeg = true;
    if (this.clear(x,z,goalX,goalZ)) { out.x = goalX; out.z = goalZ; return out; }
    this.accessible(x,z,out,true);
    if (out.x !== x || out.z !== z) { this.finalLeg = false; return out; }
    this.accessible(goalX,goalZ,this.goal);
    out.x = this.goal.x; out.z = this.goal.z;
    if (this.clear(x,z,out.x,out.z)) return out;
    if (this.dirty) this.rebuild();
    // Search backwards from the goal. Stop when no remaining corner can improve the first leg.
    for (const c of this.corners) {
      c.visited = false;
      c.cost = this.clear(c.x,c.z,out.x,out.z) ? Math.hypot(c.x-out.x,c.z-out.z) : Infinity;
    }
    let best = Infinity;
    while (true) {
      let next: Corner | undefined;
      for (const c of this.corners) if (!c.visited && c.cost < (next?.cost ?? best)) next = c;
      if (!next) break;
      next.visited = true;
      const distance = next.cost + Math.hypot(next.x-x,next.z-z);
      if (distance < best && this.clear(x,z,next.x,next.z)) {
        best = distance; out.x = next.x; out.z = next.z; this.finalLeg = false;
      }
      for (const index of next.edges) {
        const c = this.corners[index];
        c.cost = Math.min(c.cost,next.cost + Math.hypot(next.x-c.x,next.z-c.z));
      }
    }
    return out;
  }

  // Project the entire nose-to-tail footprint, including turns in place and attack lunges.
  // Each movement slice is at most 0.1 s, shorter than the narrowest vehicle crossing.
  constrain(s: Pose) {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    for (let pass = 0; pass < this.lanes.length; pass++) {
      let moved = false;
      for (const lane of this.lanes) {
        const { axisX: ax, axisZ: az } = lane;
        const along = Math.abs(fx*ax + fz*az), across = Math.abs(fz*ax - fx*az);
        const u = (s.x-lane.x)*ax + (s.z-lane.z)*az, v = (s.z-lane.z)*ax - (s.x-lane.x)*az;
        const extent = along*bodyLength + across*bodyWidth;
        const front = lane.front + extent - u, back = u - (lane.back - extent);
        const side = lane.halfWidth + across*bodyLength + along*bodyWidth - Math.abs(v);
        if (Math.min(front, back, side) <= 0) continue;
        if (side < Math.min(front, back)) {
          const shift = (Math.sign(v) || 1) * (side + .001);
          s.x -= az*shift; s.z += ax*shift;
        } else {
          const shift = front < back ? front + .001 : -back - .001;
          s.x += ax*shift; s.z += az*shift;
        }
        moved = true;
      }
      if (!moved) break;
    }
  }
}
