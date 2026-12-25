import type { BoatSwim } from './BoatSwim';
import { Vector3 } from 'three/webgpu';
import type { ManagerClearance } from '../managers/ManagerClearance';
import { ferry, subway, subwayWalkHeight, type BoardingPath, type StationPlace } from '../stations/StationLayout';
import type { EntrancePavement } from './EntranceWalk';
import type { PavementBodies, PavementBody } from './PavementBodies';
import type { RestSpot } from './StationSleepers';

type Street = Pick<PavementBodies,'obstacle'|'roomAt'>;

const shoulderPitch = .50;

const stairColumns = Math.floor(2*(subway.halfWidth-subway.rim)/shoulderPitch);

interface Traveller {
  station: number; path?: BoardingPath; body: PavementBody;
  swim?: BoatSwim; restSpot?: RestSpot; walkingToRest?: boolean; wadingAshore?: boolean;
  diversionTone?: number;
  startX: number; startZ: number; startY: number; endX: number; endZ: number;
  duration: number; progress: number; speed: number;
}

/** Walkers following the authored stairs and vehicle paths before joining the pavement. */
export class StationEgress<T extends Traveller> {
  readonly streams: T[][];
  private readonly apronBounds: { left: number; right: number; near: number; far: number }[];
  private readonly columns: number[];
  private readonly stairPressure: Float32Array;
  private readonly probe = new Vector3();
  private readonly quayWalks = new Map<T, ReturnType<NonNullable<StationPlace['ground']>['path']>>();
  private readonly returns = new Map<T, EntrancePavement>();

  constructor(private readonly places: StationPlace[], private readonly stationWalkSpeeds?: readonly number[]) {
    this.streams = places.map(() => []);
    this.apronBounds = places.map(() => ({ left: Infinity, right: -Infinity, near: Infinity, far: -Infinity }));
    this.columns = places.map(() => 0);
    this.stairPressure = new Float32Array(places.length);
  }

  roomOnApron(x: number, z: number) {
    for (let i = 0; i < this.streams.length; i++) {
      const bounds = this.apronBounds[i];
      if (x < bounds.left || x > bounds.right || z < bounds.near || z > bounds.far) continue;
      for (const p of this.streams[i]) {
        const b = p.body;
        if (Math.abs(b.y) < .75 && (b.x-x)**2 + (b.z-z)**2 < shoulderPitch**2) return false;
      }
    }
    return true;
  }

  private includeOnApron(station: number, b: PavementBody) {
    if (Math.abs(b.y) >= .75) return;
    const bounds = this.apronBounds[station];
    bounds.left = Math.min(bounds.left, b.x - shoulderPitch);
    bounds.right = Math.max(bounds.right, b.x + shoulderPitch);
    bounds.near = Math.min(bounds.near, b.z - shoulderPitch);
    bounds.far = Math.max(bounds.far, b.z + shoulderPitch);
  }

  start(p: T, lane: number, pavement: Street, spreadVehicleLoad: boolean, swim?: BoatSwim) {
    this.returns.delete(p);
    this.quayWalks.delete(p);
    const i = p.station, place = this.places[i], people = this.streams[i];
    p.path = undefined;
    if (swim) this.overboard(p,swim);
    else if (place.exit) {
      const e = place.exit, length = subway.spawnZ + subway.halfLength;
      let n = 0;
      for (; n < stairColumns; n++) {
        const col = this.columns[i];
        this.columns[i] = (col+1)%stairColumns;
        const side = (col-(stairColumns-1)/2)*shoulderPitch;
        p.startX = e.x + e.acrossX*side; p.startZ = e.z + e.acrossZ*side;
        if (this.free(people,p,p.startX,p.startZ)) break;
      }
      if (n === stairColumns) {
        this.stairPressure[i] = 1;
        return false;
      }
      p.startY = subwayWalkHeight(subway.spawnZ);
      p.endX = p.startX + e.acrossZ*length; p.endZ = p.startZ-e.acrossX*length;
      p.duration = length/p.speed;
    } else if (place.boardingExits) {
      const path = p.path = place.nextBoardingPath();
      // In a dense crowd the overflow fans out around this same door's landing.
      // Either way, the passenger leaves on the tick the vehicle releases them.
      if (spreadVehicleLoad && !this.free(people, p, path.v0.x, path.v0.z)) return false;
      p.startX = path.v0.x; p.startZ = path.v0.z; p.startY = path.v0.y;
      p.endX = path.v3.x; p.endZ = path.v3.z;
      p.duration = (path.duration ?? .64) * 1.35 / p.speed;
    } else {
      p.startX = p.endX = place.center.x+lane; p.startZ = p.endZ = place.center.z;
      p.startY = p.duration = 0;
      if (!this.free(people,p,p.startX,p.startZ) || !pavement.roomAt(p.startX,p.startZ)) return false;
    }
    p.progress = 0;
    const b = p.body;
    b.x = b.previousX = p.startX; b.z = b.previousZ = p.startZ;
    b.y = b.previousY = p.startY;
    people.push(p);
    this.includeOnApron(i, b);
    return true;
  }

  landing(p: T) {
    const place = this.places[p.station], exit = place.exit;

    let x = place.center.x, z = place.center.z;
    let doorX = x, doorY = 0, doorZ = z;
    if (exit) {
      const length = subway.spawnZ + subway.halfLength;
      x = exit.x + exit.acrossZ*length; z = exit.z-exit.acrossX*length;
      doorX = x; doorZ = z;
    } else if (p.path) {
      x = p.path.v3.x; z = p.path.v3.z;
      doorX = p.path.v0.x; doorY = p.path.v0.y; doorZ = p.path.v0.z;
    }
    return { x, z, doorX, doorY, doorZ };
  }

  overboard(p: T, swim: BoatSwim) {
    p.swim = swim;
    if (p.restSpot) p.restSpot.swim = undefined;
    p.path = undefined;
    p.startX = p.body.x = p.body.previousX = swim.rail.x;
    p.startZ = p.body.z = p.body.previousZ = swim.rail.z;
    p.startY = p.body.y = p.body.previousY = ferry.deckY;
    p.endX = swim.target.x; p.endZ = swim.target.z;
    p.progress = 0; p.duration = swim.length / p.speed;
  }

  private free(stream: T[], p: T, x: number, z: number, moving = false) {
    for (const other of stream) {
      if (p === other) continue;
      const b = other.body;
      const distance = (b.x-x)**2 + (b.z-z)**2;
      if (distance >= shoulderPitch**2 - 1e-8) continue;
      if (!moving || distance < (b.x-p.body.x)**2+(b.z-p.body.z)**2 - 1e-9) return false;
    }
    return true;
  }

  private nextProgress(p:T, dt:number, walkStep:number) {
    if (!p.duration) return 1;
    if (p.swim || p.path || p.walkingToRest || p.wadingAshore) return Math.min(1,p.progress+walkStep/p.duration);
    const length=subway.spawnZ+subway.halfLength;
    const target=p.speed*(walkStep/dt)*(1 + .4*this.stairPressure[p.station]);
    const previous=Math.hypot(p.body.vx,p.body.vz);
    return Math.min(1,p.progress+(previous+(target-previous)*Math.min(1,5*dt))*dt/length);
  }

  private walkToRest(p: T) {
    const b = p.body, spot = p.restSpot!;
    p.walkingToRest = true;
    p.path = undefined;
    p.startX = b.x; p.startZ = b.z; p.startY = b.y;
    p.endX = spot.x; p.endZ = spot.z;
    const path = this.places[p.station].ground?.path(b,spot);
    if (path) this.quayWalks.set(p,path);
    p.duration = (path?.length ?? Math.hypot(p.endX-b.x, p.endZ-b.z)) / p.speed;
    p.progress = 0;
  }

  /** Finish the short wade to dry pavement before handing a released rider to street navigation. */
  wadeAshore(p: T, shore: { x: number; z: number }, parked: boolean) {
    const b = p.body;
    this.returns.delete(p);
    this.quayWalks.delete(p);
    p.walkingToRest = false;
    p.wadingAshore = true;
    p.path = undefined;
    p.progress = 0;
    p.startX = b.x; p.startY = b.y; p.startZ = b.z;
    p.endX = shore.x; p.endZ = shore.z;
    p.duration = Math.hypot(b.x-shore.x,b.z-shore.z,b.y) / p.speed;
    if (parked) this.streams[p.station].push(p);
  }

  returnToRest(p: T, ground: EntrancePavement) {
    this.walkToRest(p);
    this.resetReturnRoute(p);
    this.returns.set(p, ground);
    this.streams[p.station].push(p);
  }

  private resetReturnRoute(p: T) {
    const b = p.body;
    b.waypoint = b.routing = false;
    b.directX = Infinity;
  }

  refreshReturns(book: (p: T) => NonNullable<T['restSpot']>) {
    for (const p of this.returns.keys()) {
      if (!p.restSpot) continue;
      const spot = book(p);
      if (p.restSpot !== spot) {
        p.restSpot = spot;
        this.walkToRest(p);
      }
      this.resetReturnRoute(p);
    }
  }

  remove(p: T) {
    const stream = this.streams[p.station];
    const index = stream.indexOf(p);
    if (index >= 0) stream.splice(index, 1);
    this.quayWalks.delete(p);
    this.returns.delete(p);
  }

  claimPavement(pavement: Street, dt: number, walkStep: number) {
    // Give pedestrians stepping off the landing the same shoulder clearance
    // as a standing person. Their next footfall opens a way into the plaza.
    for (let i = 0; i < this.streams.length; i++) {
      if (this.places[i].boardingExits) continue;
      for (const p of this.streams[i]) {
        if (this.returns.has(p)) { pavement.obstacle(p.body.x, p.body.z); continue; }
        const t = this.nextProgress(p, dt, this.stationWalkSpeeds ? dt * this.stationWalkSpeeds[i] : walkStep);
        const y = (1-t)*p.startY;
        if (y > -.4) pavement.obstacle(p.startX+t*(p.endX-p.startX),p.startZ+t*(p.endZ-p.startZ));
      }
    }
  }

  step(dt: number, walkStep: number, pavement: Street, arrived: (p: T) => void, managers?: ManagerClearance) {
    for (let i=0; i<this.streams.length; i++) {
      const stream = this.streams[i];
      const bounds = this.apronBounds[i];
      bounds.left = bounds.near = Infinity;
      bounds.right = bounds.far = -Infinity;
      let n = 0;
      for (const p of stream) {
        if (p.walkingToRest && !p.restSpot) { this.returns.delete(p); this.quayWalks.delete(p); arrived(p); continue; }
        const b = p.body;
        b.previousX = b.x; b.previousY = b.y; b.previousZ = b.z;
        const returning = this.returns.get(p);
        if (returning && !p.restSpot?.shore) {
          const stride = p.speed * (this.stationWalkSpeeds ? dt*this.stationWalkSpeeds[i] : walkStep);
          const reached = returning.walkToSpot(b, p.endX, p.endZ, stride);
          b.measureStep(dt);
          if (reached) { this.returns.delete(p); this.quayWalks.delete(p); arrived(p); continue; }
          stream[n++] = p;
          this.includeOnApron(i, b);
          continue;
        }
        const t = this.nextProgress(p, dt, this.stationWalkSpeeds ? dt * this.stationWalkSpeeds[i] : walkStep);
        const v = this.probe;
        if (p.swim) p.swim.at(t,v);
        else if (p.path) p.path.getPointAt(t,v);
        else v.set(p.startX+t*(p.endX-p.startX), (1-t)*p.startY, p.startZ+t*(p.endZ-p.startZ));
        // Maintain the swimming waterline until the final step up the bank.
        if (p.wadingAshore) v.y = p.startY * Math.min(1, (1-t)*p.duration*p.speed/1.35);
        if (p.walkingToRest) this.quayWalks.get(p)?.at(t,v);
        managers?.detour(v,p.startX,p.startZ,p.endX,p.endZ);
        if (p.swim || p.path || p.walkingToRest || p.wadingAshore || ((Math.abs(v.y) > .40 || pavement.roomAt(v.x,v.z,b.x,b.z)) && this.free(stream,p,v.x,v.z,true))) {
          b.x = v.x; b.y = v.y; b.z = v.z; p.progress = t;
        }
        b.measureStep(dt);
        // Once a person's feet reach open pavement the shared ground solver
        // takes over. Only the necessary sequence of steps on the actual
        // vehicle, ramp or platform remains constrained to that outlet curve.
        const onGround = p.path && p.progress > .15 && b.y >= -.01 && b.y < .065 &&
          !this.places[p.station].hit(b.x,b.z,.28);
        if (p.progress === 1 || (onGround && !p.restSpot)) {
          if (p.swim) {
            const shore = p.swim.shore;
            p.swim = undefined;
            if (p.restSpot && !p.diversionTone) { arrived(p); continue; }
            this.wadeAshore(p,shore,false);
            stream[n++] = p;
            continue;
          }
          p.wadingAshore = false;
          if (!p.restSpot || p.walkingToRest || p.diversionTone) {
            this.returns.delete(p); this.quayWalks.delete(p); arrived(p); continue;
          }
          // Finish the outlet walk on clear pavement before holding this passenger for a tap.
          this.walkToRest(p);
        }
        stream[n++] = p;
        this.includeOnApron(i, b);
      }
      stream.length = n;
      // Ease back to the regular climb over one second after the last full stair entrance.
      this.stairPressure[i] = n ? Math.max(0,this.stairPressure[i]-dt) : 0;
    }
  }
}
