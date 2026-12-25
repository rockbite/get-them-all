import { boatSwim, type BoatSwim } from './BoatSwim';
import { Vector3 } from 'three/webgpu';
import type { ManagerClearance } from '../managers/ManagerClearance';
import { subway, type StationPlace } from '../stations/StationLayout';
import type { PavementBody } from './PavementBodies';
import { ENTRY_ANGLE, wrapAngle } from '../gate/GateContact';

/** Shortest pavement route from a station exit to one point on the outside lip. */
export class EntranceWalk {
  length = 0;
  private x = 0; private z = 0;
  private tangentX = 0; private tangentZ = 0;
  private lip = 0; private angle = 0;
  private arc = 0; private direction = 0;

  set(x: number, z: number, lip: number, angle: number) {
    this.x = x; this.z = z;
    this.lip = lip; this.angle = angle;
    const turn = wrapAngle(Math.atan2(z, x) - angle);
    const tangent = Math.acos(Math.min(1, lip / Math.hypot(x, z)));
    this.arc = Math.max(0, Math.abs(turn) - tangent) * lip;
    this.direction = Math.sign(turn);
    const end = angle + this.direction * this.arc / lip;
    this.tangentX = lip * Math.cos(end);
    this.tangentZ = lip * Math.sin(end);
    this.length = Math.hypot(x - this.tangentX, z - this.tangentZ) + this.arc;
  }

  at(left: number, lip: number, angle: number, out: { x: number; z: number }, managers?: ManagerClearance) {
    if (left <= this.arc) {
      const a = angle + this.direction * left / this.lip;
      out.x = lip * Math.cos(a); out.z = lip * Math.sin(a);
      return;
    }
    const t = Math.min(1, (left - this.arc) / (this.length - this.arc));
    out.x = this.tangentX + t * (this.x - this.tangentX);
    out.z = this.tangentZ + t * (this.z - this.tangentZ);
    if (lip !== this.lip || angle !== this.angle) {
      // The wheel grows smoothly under people already crossing the pavement.
      const r = Math.hypot(out.x, out.z);
      const a = Math.atan2(out.z, out.x) + (1-t)*(angle-this.angle);
      const adjusted = Math.max(lip, r + (1-t)*(lip-this.lip));
      out.x = adjusted * Math.cos(a); out.z = adjusted * Math.sin(a);
    }
    managers?.detour(out, this.x, this.z, this.tangentX, this.tangentZ);
  }
}

const tile = .5;
const stepX = [1, 0, -1, 0, 1,-1,-1, 1];
const stepZ = [0, 1, 0,-1, 1, 1,-1,-1];

/** Local navigation around the fixed station floorplans. Most of the plaza is
 * open ground. Walk directly there; share a grid route only at an obstruction. */
export class EntrancePavement {
  revision = 0;
  private readonly sample = new Vector3();
  private lip = 0;
  private left = 0;
  private top = 0;
  private width = 0;
  private height = 0;
  private readonly cells = new Map<number, boolean>();
  private readonly outlets = new Set<number>();
  private readonly routes = new Map<number, Uint8Array>();
  private solids = new Uint8Array(0);
  private shoreline = new Uint8Array(0);
  private narrow = new Uint8Array(0);
  private work = new Int32Array(0);
  private managers?: ManagerClearance;

  constructor(private readonly places: readonly StationPlace[]) {}

  clear(lip: number, managers?: ManagerClearance) {
    this.revision++;
    this.lip = lip;
    this.managers = managers;
    this.activeSwims.clear();
    this.cells.clear();
    this.outlets.clear();
    // The gangways and landing corridors belong to disembarking walkers.
    // Rasterise once per layout, including the curves that cross open ground.
    const stamp = (x: number, z: number, radius: number) => {
      const cx = Math.floor(x*5), cz = Math.floor(z*5);
      const reach = Math.ceil(radius*5);
      for (let dx=-reach; dx<=reach; dx++) for (let dz=-reach; dz<=reach; dz++) {
        const xx = cx+dx, zz = cz+dz;
        if (((xx+.5)/5-x)**2 + ((zz+.5)/5-z)**2 <= radius*radius) this.outlets.add(xx*65536+zz);
      }
    };
    for (const place of this.places) {
      if (place.exit) {
        const e=place.exit, length=subway.spawnZ+subway.halfLength;
        for (let side=-subway.halfWidth; side<=subway.halfWidth; side+=.2) {
          const x=e.x+side*e.acrossX+length*e.acrossZ;
          const z=e.z+side*e.acrossZ-length*e.acrossX;
          stamp(x,z,.95);
        }
      }
      if (!place.boardingExits) continue;
      for (const door of place.boardingExits) for (const path of door.paths) {
        // Nearby authored lanes share the same portal. Sample any that extend
        // beyond the station model so the full width of a gangway remains clear.
        for (let k=0; k<=18; k++) {
          const v = path.getPoint(k/18, this.sample);
          stamp(v.x,v.z,.57);
        }
        stamp(path.v3.x,path.v3.z,1.05);
      }
    }
    this.routes.clear();
    // Stations move outward when the wheel grows. Build navigation lazily
    // the first time a pedestrian needs to pass a fixture at the new size.
    this.width = 0;
  }

  blocked(x: number, z: number) {
    const cx = Math.floor(x*5), cz = Math.floor(z*5);
    const key = cx*65536+cz;

    const cached = this.cells.get(key);
    if (cached !== undefined) return cached;
    x = (cx+.5)/5; z = (cz+.5)/5;
    const ground = this.places[0]?.ground;
    let solid = ground !== undefined && !ground.isDry(x,z);
    for (const place of this.places) {
      if (!place.hit(x,z,.27)) continue;
      solid = true;
      break;
    }
    this.cells.set(key,solid);
    return solid;
  }

  leaveOutlet(b: PavementBody, dx: number, dz: number) {
    if (!this.blocked(b.x,b.z)) return;
    // An authored ramp may end inside its reserved walkway or the padded
    // footprint. Finish leaving it along the nearest clear outward ray.
    const start = Math.atan2(dz,dx);
    let best = Infinity;
    for (let k=0; k<24; k++) {
      const turn = (k%2 ? 1 : -1)*Math.ceil(k/2)*Math.PI/12;
      const cx = Math.cos(start+turn), cz = Math.sin(start+turn);
      for (let d=.22; d<=4; d+=.2) {
        const x=b.x+cx*d, z=b.z+cz*d;
        if (this.blocked(x,z) || this.managers?.contains(x,z)) continue;
        const cost = d + Math.abs(turn)*.5;
        if (cost < best) { best = cost; b.waypoint = true; b.wayX = x; b.wayZ = z; b.waypointTravel = 2*d; }
        break;
      }
    }
  }

  /** Keep the place where people finish stepping off vehicles and stairs
   * available for movement. Waiting rows start beyond the landing. */
  canStand(x: number, z: number) {
    return !this.outlets.has(Math.floor(x*5)*65536+Math.floor(z*5)) &&
      !this.blocked(x,z) && !this.managers?.contains(x,z);
  }

  private readonly activeSwims = new Map<StationPlace, BoatSwim[]>();

  swimFromBoat(place: StationPlace, spot: {x: number; z: number}, shore: {x: number; z: number}) {
    const route = boatSwim(place, this.places, spot, shore);
    if (route) {
      // Active passengers can use the same verified channel exits as resting passengers.
      const routes = this.activeSwims.get(place) ?? [];
      if (!this.activeSwims.has(place)) this.activeSwims.set(place, routes);
      if (routes.length < 24) routes.push(route);
    }
    return route;
  }

  swimmingShore(place: StationPlace, spot: {x: number; z: number}) {
    const ground = place.ground!;
    // A swimmer may land beside a boat or a manager blocking the nearest bit of bank.
    const phase = Math.sin(spot.x*3.2 + spot.z*2.7);
    for (const offset of [0, phase*1.4, .45, -.45, .9, -.9, 1.7, -1.7, 2.5, -2.5]) {
      const shore = ground.wadingEntry(spot.x, spot.z, offset);
      if (shore && this.clearWadingRoute(shore,spot)) return shore;
    }
  }

  activeSwim(place: StationPlace, serial: number) {
    let routes = this.activeSwims.get(place);
    if (!routes) {
      routes = [];
      // Share the routes for active swimmers heading straight back to the island.
      for (let i=0; i<120; i++) {
        const angle = i*2.39996323, radius = 2+Math.sqrt(i)*.63;
        const spot = {x: place.center.x + radius*Math.cos(angle), z: place.center.z + radius*Math.sin(angle)};
        const shore = this.swimmingShore(place,spot);
        if (!shore) continue;
        const route = boatSwim(place,this.places,spot,shore);
        if (route) routes.push(route);
      }
      this.activeSwims.set(place,routes);
    }
    if (routes.length) return routes[serial % routes.length];
  }

  clearWadingRoute(shore: { x: number; z: number }, spot: { x: number; z: number }) {
    if (!this.canStand(shore.x, shore.z) || this.places[0]?.ground?.isDry(spot.x,spot.z)) return false;
    const steps = Math.ceil(Math.hypot(spot.x-shore.x, spot.z-shore.z)/.3);
    for (let n = 1; n <= steps; n++) {
      const t = n/steps, x = shore.x + (spot.x-shore.x)*t, z = shore.z + (spot.z-shore.z)*t;
      if (!this.places[0]!.ground!.insideChannelExtent(x,z) || this.outlets.has(Math.floor(x*5)*65536+Math.floor(z*5)) || this.managers?.contains(x,z) || this.places[0]?.ground?.hitsProp(x,z) ||
          this.places.some(place => place.hit(x,z,.30))) return false;
    }
    return true;
  }

  private build() {
    let x0 = -this.lip, z0 = -this.lip, x1 = this.lip, z1 = this.lip;
    for (const place of this.places) {
      x0 = Math.min(x0, place.center.x); x1 = Math.max(x1, place.center.x);
      z0 = Math.min(z0, place.center.z); z1 = Math.max(z1, place.center.z);
    }
    const harbor = this.places[0]?.ground;
    if (harbor) for (const row of harbor.spec.shore) {
      if (row.depth < 0) continue;
      for (const edge of ['left','right'] as const) {
        const point = harbor.point(harbor.bank(row,edge),row.depth);
        x0 = Math.min(x0,point.x); x1 = Math.max(x1,point.x);
        z0 = Math.min(z0,point.z); z1 = Math.max(z1,point.z);
      }
    }
    this.left = Math.floor(x0/tile)-18; this.top = Math.floor(z0/tile)-18;
    this.width = Math.ceil(x1/tile)-this.left+19;
    this.height = Math.ceil(z1/tile)-this.top+19;
    const size = this.width*this.height;
    if (this.solids.length < size) {
      this.solids = new Uint8Array(size);
      this.narrow = new Uint8Array(size);
      this.work = new Int32Array(size);
    }
    if (harbor && this.shoreline.length < size) this.shoreline = new Uint8Array(size);
    for (let z=0; z<this.height; z++) for (let x=0; x<this.width; x++) {
      const px = (this.left+x+.5)*tile, pz = (this.top+z+.5)*tile;
      const i = z*this.width+x;
      if (harbor) {
        // The solver occupies the whole navigation tile, including its corners.
        const r = tile/2;
        this.shoreline[i] = +(!harbor.isDry(px-r,pz-r) || !harbor.isDry(px-r,pz+r) ||
          !harbor.isDry(px+r,pz-r) || !harbor.isDry(px+r,pz+r));
      }
      this.solids[i] = +(!!this.shoreline[i] || px*px+pz*pz < this.lip*this.lip || this.blocked(px,pz) ||
        this.blocked(px-.20,pz-.20) || this.blocked(px+.20,pz-.20) || this.blocked(px-.20,pz+.20) || this.blocked(px+.20,pz+.20) ||
        !!this.managers?.contains(px,pz));
    }
    for (let z=0; z<this.height; z++) for (let x=0; x<this.width; x++) {
      const cell=z*this.width+x;
      let edge=this.solids[cell];
      for (let dz=-1; !edge && dz<=1; dz++) for (let dx=-1; !edge && dx<=1; dx++) {
        if (x+dx>=0 && x+dx<this.width && z+dz>=0 && z+dz<this.height) edge=this.solids[cell+dx+dz*this.width];
      }
      this.narrow[cell]=edge;
    }
  }

  accessible(x: number, z: number, toX: number, toZ: number) {
    if (!this.canStand(x,z)) return false;
    if (!this.width) this.build();
    const ix = Math.floor(x/tile)-this.left, iz = Math.floor(z/tile)-this.top;
    if (ix<0 || ix>=this.width || iz<0 || iz>=this.height) return true;
    const gx = Math.max(0, Math.min(this.width-1, Math.floor(toX/tile)-this.left));
    const gz = Math.max(0, Math.min(this.height-1, Math.floor(toZ/tile)-this.top));
    return this.field(gz*this.width+gx)[iz*this.width+ix] !== 0;
  }

  walkingField(lanes: readonly { x: number; z: number }[]) {
    if (!this.width) this.build();
    const seeds: number[] = [];
    for (const lane of lanes) {
      const scale = 1 + .8 / Math.max(1, this.lip);
      const x = Math.floor(lane.x*scale/tile) - this.left, z = Math.floor(lane.z*scale/tile) - this.top;
      if (x >= 0 && x < this.width && z >= 0 && z < this.height) seeds.push(z*this.width+x);
    }
    const directions = this.field(-1, seeds);
    const cells = directions.slice();
    for (let i = 0; i < cells.length; i++) {
      cells[i] |= (this.solids[i] << 4) | (this.narrow[i] << 5) | ((this.shoreline[i] ?? 0) << 6);
    }
    if (this.places[0]?.ground) {
      // A legal standing spot can share a half-metre tile with the shoreline. Give
      // those edge tiles a one-way exit into the existing field when the station wakes.
      let count=0;
      for (let i=0; i<cells.length; i++) {
        if (!this.shoreline[i]) continue;
        const x=i%this.width, z=Math.floor(i/this.width);
        for (let d=0; d<4; d++) {
          const nx=x+stepX[d], nz=z+stepZ[d];
          if (nx<0 || nx>=this.width || nz<0 || nz>=this.height) continue;
          const next=nz*this.width+nx;
          if (!directions[next] || this.solids[next]) continue;
          cells[next] |= 128;
          if (!(cells[i] & 15)) { cells[i] |= d+1; this.work[count++]=i; }
        }
      }
      // At a corner the only clear tile can be diagonal. Link a second ring by
      // cardinal steps, so the first contact with either tile edge always has an exit.
      for (let j=0; j<count; j++) {
        const i=this.work[j], x=i%this.width, z=Math.floor(i/this.width);
        for (let d=0; d<4; d++) {
          const nx=x-stepX[d], nz=z-stepZ[d];
          if (nx<0 || nx>=this.width || nz<0 || nz>=this.height) continue;
          const next=nz*this.width+nx;
          if (this.shoreline[next] && !(cells[next] & 15)) cells[next] |= d+1;
        }
      }
    }
    return {cells, width:this.width, height:this.height, left:this.left, top:this.top};
  }

  private field(goal: number, seeds?: number[]) {
    const existing = this.routes.get(goal);
    if (existing) return existing;
    const {width, height, work, solids} = this;
    const directions = new Uint8Array(width*height);
    // Quantisation can put the destination one cell into a solid. Pick its
    // closest clear neighbour, including when the goal is on the circular lip.
    let first = seeds?.[0] ?? goal;
    if (solids[first]) {
      let nearest = Infinity;
      const gx = first%width, gz = Math.floor(first/width);
      for (let z=Math.max(0,gz-12); z<=Math.min(height-1,gz+12); z++) for (let x=Math.max(0,gx-12); x<=Math.min(width-1,gx+12); x++) {
        const cell = z*width+x, distance = (x-gx)**2 + (z-gz)**2;
        if (!solids[cell] && distance < nearest) { nearest = distance; first = cell; }
      }
    }
    let end=1;
    work[0]=first; directions[first]=9;
    if (seeds) for (const cell of seeds) {
      if (!solids[cell] && !directions[cell]) { directions[cell]=9; work[end++]=cell; }
    }
    // Prefer continuous two-person passages. Then connect each narrow landing
    // to the nearest part of that network, keeping single-file routes available.
    for (const walls of [this.narrow,solids]) {
      for (let cursor=0; cursor<end; cursor++) {
        const cell=work[cursor], x=cell%width, z=Math.floor(cell/width);
        for (let d=0; d<8; d++) {
          const nx=x-stepX[d], nz=z-stepZ[d], next=nz*width+nx;
          if (nx<0 || nx>=width || nz<0 || nz>=height || directions[next] || walls[next]) continue;
          if (d>=4 && (walls[nz*width+x] || walls[z*width+nx])) continue;
          directions[next]=d+1;
          work[end++]=next;
        }
      }
    }
    this.routes.set(goal,directions);
    return directions;
  }

  steer(b: PavementBody, goalX: number, goalZ: number) {
    b.goalX = goalX; b.goalZ = goalZ;
    b.waypointTravel -= b.stride;
    if (b.waypoint && b.waypointTravel > 0 && Math.hypot(b.wayX-b.x,b.wayZ-b.z) > .22) {
      b.goalX = b.wayX; b.goalZ = b.wayZ;
      return;
    }
    b.waypoint = false;
    if (!b.routing && (b.x-b.directX)**2 + (b.z-b.directZ)**2 < .42**2 &&
        (goalX-b.directGoalX)**2 + (goalZ-b.directGoalZ)**2 < .20**2) return;
    const dx = goalX-b.x, dz = goalZ-b.z, distance = Math.hypot(dx,dz);
    if (distance < .06) return;
    // People behind the first row must see the same obstruction in time to
    // turn around it. Otherwise they press the turning row into the fixture.
    if (!this.width) this.build();
    const look = b.routing ? distance : Math.min(distance,8);
    let direct = true;
    for (let s=1, steps=Math.ceil(look/.34); s<=steps; s++) {
      const t = s*look/(steps*distance), x = b.x+dx*t, z = b.z+dz*t;
      const ix=Math.floor(x/tile)-this.left, iz=Math.floor(z/tile)-this.top;
      if (ix<0 || ix>=this.width || iz<0 || iz>=this.height || !this.solids[iz*this.width+ix]) continue;
      if (this.blocked(x,z) || this.managers?.contains(x,z) || x*x+z*z < (this.lip-.005)**2) { direct = false; break; }
    }
    if (direct) {
      b.directX=b.x; b.directZ=b.z; b.directGoalX=goalX; b.directGoalZ=goalZ;
      b.routing=false;
      return;
    }
    b.routing = true;
    const ix = Math.floor(b.x/tile)-this.left, iz = Math.floor(b.z/tile)-this.top;
    if (ix<0 || ix>=this.width || iz<0 || iz>=this.height) return;
    // A distant group passes the station fixtures together, then fans into the
    // full entrance. Opposing directions at a narrow gangway can lock both rows.
    const radius=Math.hypot(b.x,b.z), goalRadius=Math.hypot(goalX,goalZ);
    const fanDistance=Math.max(4,this.lip*.4);
    if (b.streetRoute === undefined) b.streetRoute=radius>goalRadius+fanDistance+3;
    if (b.streetRoute && radius<goalRadius+fanDistance) b.streetRoute=false;
    const routeX=b.streetRoute ? (this.lip+2)*Math.cos(ENTRY_ANGLE) : goalX;
    const routeZ=b.streetRoute ? (this.lip+2)*Math.sin(ENTRY_ANGLE) : goalZ;
    const gx = Math.max(0, Math.min(this.width-1, 4*Math.floor((routeX/tile-this.left)/4)+2));
    const gz = Math.max(0, Math.min(this.height-1, 4*Math.floor((routeZ/tile-this.top)/4)+2));
    const directions = this.field(gz*this.width+gx);
    let nextX = ix, nextZ = iz;
    const dir = directions[iz*this.width+ix]-1;
    if (dir < 0 || dir > 7) {
      // At the edge of a fixture the body can already be outside while its
      // coarse navigation cell is solid. Step to the best reachable neighbour.
      let best = Infinity;
      for (let d=0; d<8; d++) {
        const nx = ix+stepX[d], nz=iz+stepZ[d];
        if (nx<0 || nx>=this.width || nz<0 || nz>=this.height || !directions[nz*this.width+nx]) continue;
        const px = (this.left+nx+.5)*tile, pz = (this.top+nz+.5)*tile;
        if (this.blocked((px+b.x)/2,(pz+b.z)/2)) continue;
        const cost = Math.hypot(px-b.x,pz-b.z) + .55*Math.hypot(px-goalX,pz-goalZ);
        if (cost < best) { best = cost; nextX = nx; nextZ = nz; }
      }
      if (best === Infinity) return;
    } else {
      nextX += stepX[dir]; nextZ += stepZ[dir];
      if (directions[nextZ*this.width+nextX] === dir+1) { nextX += stepX[dir]; nextZ += stepZ[dir]; }
    }
    b.goalX = b.wayX = (this.left+nextX+.5)*tile;
    b.goalZ = b.wayZ = (this.top+nextZ+.5)*tile;
    b.waypointTravel = Math.max(.65,2*Math.hypot(b.wayX-b.x,b.wayZ-b.z));
    b.waypoint = true;
  }

  /** A returning passenger returns across the plaza to a station reservation, which can lie
   * on the other side of a building. Use that destination for routing instead of the entrance. */
  walkToSpot(b: PavementBody, x: number, z: number, stride: number) {
    b.streetRoute = false;
    b.stride = stride;
    this.steer(b, x, z);
    const dx = b.goalX-b.x, dz = b.goalZ-b.z, distance = Math.hypot(dx, dz);
    if (distance > 0) {
      const step = Math.min(1, stride/distance);
      b.x += dx*step; b.z += dz*step;
    }
    this.managers?.detour(b, b.previousX, b.previousZ, x, z);
    const radius = Math.hypot(b.x, b.z);
    if (radius < this.lip && radius > 0) {
      // If the growing wheel just overtook this rider, walk back outside at their normal pace.
      const oldRadius = Math.hypot(b.previousX, b.previousZ);
      if (oldRadius < this.lip && oldRadius > 0) {
        const out = Math.min(this.lip, oldRadius + stride) / oldRadius;
        b.x = b.previousX*out; b.z = b.previousZ*out;
      } else {
        b.x *= this.lip/radius; b.z *= this.lip/radius;
      }
    }
    this.slide(b);
    return Math.abs(b.x-x) < .000001 && Math.abs(b.z-z) < .000001;
  }

  slide(b: PavementBody) {
    if (Math.floor(b.x*5) === Math.floor(b.previousX*5) &&
        Math.floor(b.z*5) === Math.floor(b.previousZ*5)) return;
    if (!this.blocked(b.x,b.z) || this.blocked(b.previousX,b.previousZ)) return;
    b.waypoint = false;
    if (!this.blocked(b.x,b.previousZ)) b.z = b.previousZ;
    else if (!this.blocked(b.previousX,b.z)) b.x = b.previousX;
    else { b.x = b.previousX; b.z = b.previousZ; }
  }
}
