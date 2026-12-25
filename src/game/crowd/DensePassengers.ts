import type { Camera } from 'three/webgpu';
import { EntranceLane, Passenger, stages } from './StationPassenger';
import { PassengerTap } from './PassengerTap';
import { PavementWander } from './PavementWander';
import { DiversionRestore, type DivertedLoads } from './DiversionRestore';
import { StationSleepers, wakeSeconds } from './StationSleepers';
import { PackedApproach } from './PackedApproach';
import type { TransportStop } from '../stations/TransportStop';
import type { Gate } from '../Gate';
import type { SceneRun } from '../economy/SceneRun';
import { ENTRY_ANGLE } from '../gate/GateContact';
import type { StationPlace } from '../stations/StationLayout';
import type { DoorTraffic } from './DoorTraffic';
import tuning from '../data/wheel-flow.json';
import { StationEgress } from './StationEgress';
import { EntrancePavement } from './EntranceWalk';
import { entryPressureDepth } from './walkingPace';
import { PavementBodies, PavementBody, walkerDiameter } from './PavementBodies';
import { CrowdDiversion, type DiversionEffects } from './CrowdDiversion';

const tau = 2 * Math.PI;
const rowPitch = .53;

/** Radius of a group spawned together on open pavement. */
export const pavementGroupRadius = (count: number) => .35 * Math.sqrt(count);

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Metres per second of the run from a full doorway to a held pavement place. */
const emergeSpeed = 5;

/** One full-size body per passenger from the station outlet to the door.
 * DoorTraffic takes ownership as soon as the walker reaches a free opening. */
export class DensePassengers {
  readonly people: Passenger[] = [];
  readonly sinking: { x: number; z: number; yaw: number; serial: number; moving: boolean; resting: boolean; vip: boolean; until: number }[] = [];
  get harbor() { return this.places[0]?.ground; }

  /** One uniform draw from the live crowd. Dry, boarded and still-emerging riders are safe. */
  drownSample(lost: (slot: number, resting: boolean, x: number, z: number) => void) {
    if (!this.people.length || !this.harbor?.tide) return false;
    const p = this.people[Math.floor(Math.random()*this.people.length)];
    if (p.stage === stages.emerge && !p.walkingToRest && !p.wadingAshore && !p.swim) return false;
    if (p.emergeSeconds && this.renderTime < p.appearedAt + p.emergeSeconds) return false;
    const b = p.body;
    if (b.y > .23*this.harbor.tide || !this.harbor.floodedAt(b.x,b.z)) return false;
    this.sinking.push({ x:b.x, z:b.z, yaw:b.yaw, serial:p.serial, moving:b.gaitSpeed > .12,
      resting:!!p.restSpot, vip:!!p.fare?.role, until:this.renderTime+.45 });
    lost(p.station, !!p.restSpot, b.x, b.z);
    this.removeWalker(p);
    return true;
  }
  readonly sleepers?: StationSleepers<Passenger>;
  readonly allStreams = [this.people];
  packed?: PackedApproach<Passenger>;
  readonly emerging: Passenger[][];
  get renderTime() { return this.seconds - (1-this.viewAlpha)*this.lastDt; }
  private get floor() { return this.packed ?? this.pavement; }
  readonly unpaidByStation: number[];
  readonly visibleByStation: number[];
  drawn = 0;
  private readonly pool: Passenger[] = [];
  private readonly lanes: EntranceLane[] = [];
  private pavement = new PavementBodies();
  private readonly ground: EntrancePavement;
  private laneWidth = 0;
  private laneLip = 0;
  private occupants=new Float32Array(0);
  private density=new Float32Array(0);
  private sideStep=new Int8Array(0);
  private managerCenters?: ReadonlyArray<{ x: number; z: number }>;
  private near = 0;
  private readonly candidates: Passenger[] = [];
  private readonly egress: StationEgress<Passenger>;
  private seconds = 0;
  private frame = 0;
  private lastDt = 1/60;
  private lastPaceStep = 1/60;

  private viewAlpha = 1;
  private seed = 742739;
  private serial = 0;
  private diversion?: CrowdDiversion<Passenger>;
  private onStationArrival: (() => number | null) | null = null;
  private restore?: DiversionRestore;
  private readonly wandering: Passenger[] = [];
  private wander?: PavementWander;
  diversionRevision = 0;
  get divertedCount() { return this.diversion?.count ?? 0; }
  get divertedColor() { return this.diversion?.color; }
  get diversionEffects() { return this.diversion?.effects; }
  setDiversionEffects(effects: DiversionEffects | undefined) {
    if (!effects && !this.diversion) return;
    this.diversions().setEffects(effects);
    this.diversionRevision++;
  }
  get releaseFlashStrength() { return this.diversion?.recoveryStrength(this.renderTime) ?? 0; }
  highlightRelease() { this.diversion?.showRecovery(this.seconds); }

  get nearbyWalkers() { return this.near; }

  waiting = 0;

  constructor(private readonly run: SceneRun, private readonly places: StationPlace[], private readonly gate: Gate,
    private readonly traffic: DoorTraffic) {
    if (run.restingLoads) this.sleepers = new StationSleepers(places, run.restingLoads,
      person => this.place(person), (x,z) => this.floor.roomAt(x,z,x,z,walkerDiameter));
    this.ground = new EntrancePavement(places);
    this.egress = new StationEgress(places, run.stationWalkSpeeds);
    this.emerging = [...this.egress.streams, ...(this.sleepers?.parked ?? []), this.wandering];
    this.unpaidByStation = places.map(() => 0);
    this.visibleByStation = places.map(() => 0);
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  unload(i: number, requested: number, useApron = true, origin?: { x: number; z: number }, manualBatch?: 'sleeping' | 'claimed', restoring = false) {
    const count = Math.max(0, Math.min(tuning.maximumSimulatedPassengers - this.people.length, Math.floor(requested)));
    if (!count) return 0;
    this.syncApproach();
    if (!this.packed && this.people.length + count >= 768) {
      this.packed = new PackedApproach();
      this.packed.layout(this.ground, this.lanes);
      for (const lane of this.lanes) {
        for (const p of lane.people) {
          this.pavement.remove(p.body);
          p.packed = this.packed; this.packed.add(p);
        }
        lane.people.length = 0;
      }
    }
    let released = 0;
    for (; released < count; released++) {
      const p = this.pool.pop() ?? new Passenger();
      p.station = i;
      p.lane = this.random() * 2 - 1;
      p.phase = this.random() * tau; p.speed = 1.35*(.87 + this.random()*.26); p.progress = 0;
      p.beginExit();
      const place = this.places[i];
      const swim = !origin && manualBatch !== 'sleeping' && place.ground?.closedEnd && this.sleepers &&
        !this.sleepers.dryPlace(place,this.ground,this.laneLip) ? this.ground.activeSwim(place,this.serial) : undefined;
      if (origin) {
        const angle = released * 2.4, radius = pavementGroupRadius(released);
        const x = origin.x + Math.cos(angle)*radius, z = origin.z + Math.sin(angle)*radius;
        p.path = undefined;
        p.body.y = p.body.previousY = 0;
        this.startBody(p, x, z);
        p.stage = stages.walk;
        p.speed *= 1.8;
        p.appearedAt = this.seconds;
      } else if (!this.egress.start(p,p.lane,this.floor,useApron,swim)) {
        if (!useApron || !this.groupArrival(p,count)) {
          this.pool.push(p);
          break;
        }
      }
      if (manualBatch === 'sleeping') {
        p.restSpot = this.sleepers!.reserve(this.places[i], p.path, this.ground, this.laneLip);
        if (!p.restSpot) { this.egress.remove(p); this.pool.push(p); break; }
        if (p.restSpot.swim) this.egress.overboard(p,p.restSpot.swim);
        this.sleepers!.groups[i].push(p);
      }
      const exit = this.places[i].exit;
      const yaw = p.path ? Math.atan2(p.path.v0.x-p.path.v1.x,p.path.v0.z-p.path.v1.z) :
        p.stage === stages.emerge && exit ? Math.atan2(-exit.acrossZ,exit.acrossX) : Math.atan2(p.body.x,p.body.z);
      p.yaw = p.body.previousYaw = p.body.yaw = yaw;
      p.body.vx = p.body.vz = 0;
      p.body.phase = p.body.endPhase = p.phase; p.body.speed = 0;
      p.body.previousGaitSpeed = p.body.gaitSpeed = 0;
      p.px = p.x = p.body.x; p.py = p.y = p.body.y; p.pz = p.z = p.body.z;
      if (p.stage === stages.walk) this.joinApproach(p);
      p.index = this.people.length; p.serial = this.serial++;
      this.traffic.fares?.track(p, i, restoring);
      this.people.push(p);
      this.restore?.reserve(p, !restoring && !manualBatch);
      if (!origin && !restoring && !this.sleepers?.takeReconstructed(i, manualBatch) && !this.restore?.reserved.has(p)) {
        const color = this.onStationArrival?.();
        if (color != null) this.diversions().divertPassenger(p, color);
      }
    }
    if (!manualBatch) this.unpaidByStation[i] += released;
    return released;
  }

  waitingToExit(slot: number) {
    if (!this.sleepers) return 0;
    return this.sleepers.claimedToExit[slot] || (this.run.restingLoads![slot] - this.sleepers.groups[slot].length);
  }

  unloadResting(services?: ReadonlyMap<number, TransportStop>) {
    const sleepers = this.sleepers, loads = this.run.restingLoads;
    if (!sleepers || !loads) return;
    for (let slot = 0; slot < loads.length; slot++) {
      const left = this.waitingToExit(slot);
      if (left <= 0) continue;
      const vehicle = services?.get(slot);
      const due = vehicle ? vehicle.available(left, 1) : Math.min(left, 24);
      if (due) {
        const claimed = sleepers.claimedToExit[slot] > 0;
        const sent = this.unload(slot, due, false, undefined, claimed ? 'claimed' : 'sleeping');
        vehicle?.take(sent, 1);
        if (claimed) {
          sleepers.claimedToExit[slot] -= sent;
          if (!sleepers.claimedToExit[slot]) vehicle?.departManualTrip();
        }
      }
    }
  }

  canWakeStation(slot: number) {
    return !!this.sleepers?.groups[slot].length;
  }

  wakeStation(slot: number, manualCount?: number) {
    this.restore?.wake(slot, manualCount === undefined);
    const sent = this.sleepers?.release(slot, (p, spot) => {
      if (p.diversionTone) return;
      p.wakeUntil = this.seconds + wakeSeconds;
      if (spot.shore && (p.stage === stages.resting || p.walkingToRest) && p.body.y < 0) {
        this.egress.wadeAshore(p, spot.shore, p.stage === stages.resting);
        p.stage = stages.emerge;
      } else if (p.stage === stages.resting) this.startWalk(p);
    }, manualCount === undefined) ?? 0;
    if (manualCount !== undefined) this.sleepers!.claimedToExit[slot] = manualCount - sent;
    this.unpaidByStation[slot] += manualCount ?? sent;
    return sent;
  }

  /** Scatter a vehicle batch around the landing. The pavement solver separates it after release. */
  private groupArrival(p: Passenger, count: number) {
    const vehiclePath = p.path;
    const {x, z, doorX, doorY, doorZ} = this.egress.landing(p);
    p.path = undefined;
    const radial = Math.max(1,Math.hypot(x,z)), ux = x/radial, uz = z/radial;
    const party = Math.max(count,this.run.outingCount(p.station));
    const spread = Math.max(1.35,.62*Math.sqrt(party));
    // A train can pull in while the preceding parties still fill its apron.
    // Extend that same drop-off area until a full shoulder-width space opens.
    const occupiedSpread = Math.sqrt(this.unpaidByStation[p.station]+party);
    const wallX = -Math.sin(this.gate.wallAngle), wallZ = Math.cos(this.gate.wallAngle);
    const goalX = (this.laneLip+1)*Math.cos(ENTRY_ANGLE), goalZ = (this.laneLip+1)*Math.sin(ENTRY_ANGLE);
    const attempts = 42;
    for (let n=0; n<attempts; n++) {
      // Start beside the landing, then search the back and flanks of the
      // apron when earlier cohorts still occupy those closer positions.
      const range = n < 12 ? spread : n < 24 ? spread*1.65 :
        Math.max(spread*2.5, occupiedSpread * (.7+(n-24)/14));
      const side = (this.random()*2-1)*range;
      const depth = this.random()*(1+range*.8)-1;
      let px = x+ux*depth+uz*side, pz = z+uz*depth-ux*side;
      if (px*px+pz*pz < (this.laneLip+1.3)**2 || px*wallX+pz*wallZ < 1.25 ||
        !this.ground.accessible(px,pz,goalX,goalZ)) {
        if (!vehiclePath || n + 1 < attempts) continue;
        px = x; pz = z; // The authored landing is the fallback on a narrow platform.
      }
      if (!vehiclePath && (!this.egress.roomOnApron(px,pz) || !this.floor.roomAt(px,pz,px,pz,.49))) continue;
      p.body.y = p.body.previousY = 0;
      this.startBody(p,px,pz);
      p.startX = p.endX = px; p.startZ = p.endZ = pz; p.startY = 0;
      p.stage = stages.walk; p.appearedAt = this.seconds;
      p.scale = 0;
      // When the doorway itself is full the rest of the load still pours out of it:
      // each person is drawn running from the door to the pavement place they hold.
      p.doorX = doorX; p.doorY = doorY; p.doorZ = doorZ;
      p.emergeSeconds = clamp(Math.hypot(px-doorX,pz-doorZ)/emergeSpeed,.35,1.1);
      return true;
    }
    return false;
  }

  private readonly startWalk = (p: Passenger) => {
    if (p.diversionTone) { this.startWandering(p, true); return; }
    if (p.restSpot) {
      const b = p.body;
      p.stage = stages.resting;
      b.previousX = b.x; b.previousY = b.y; b.previousZ = b.z;
      b.previousYaw = b.yaw; b.phase = b.endPhase;
      b.speed = b.previousGaitSpeed = b.gaitSpeed = b.vx = b.vz = 0;
      this.sleepers!.park(p.station, p);
      return;
    }
    const prevX = p.body.previousX, prevZ = p.body.previousZ;
    p.stage = stages.walk; p.path = undefined; p.progress = 0;
    this.startBody(p, p.body.x, p.body.z);
    p.body.previousX = prevX; p.body.previousZ = prevZ;
    this.ground.leaveOutlet(p.body,p.body.x-prevX,p.body.z-prevZ);
    this.joinApproach(p);
    p.y = p.body.y;
  };

  private startBody(p: Passenger, x: number, z: number) {
    const b = p.localBody;
    if (this.packed) {
      b.x = b.previousX = x; b.z = b.previousZ = z;
    } else this.pavement.add(b, x, z);
  }

  private joinApproach(p: Passenger) {
    if (this.packed) {
      if (p.packedSlot < 0) { p.packed = this.packed; this.packed.add(p); }
      return;
    }
    const count = this.lanes.length;
    p.laneIndex = Math.min(count-1, Math.floor((p.lane+1)*.5*count));
    const people = this.lanes[p.laneIndex].people;
    p.laneSlot = people.length;
    people.push(p);
  }

  private leaveApproach(p: Passenger) {
    const people = this.lanes[p.laneIndex].people;
    const last = people.pop()!;
    if (last !== p) { people[p.laneSlot] = last; last.laneSlot = p.laneSlot; }
    p.laneSlot = -1;
  }

  private syncApproach() {
    const bodyRadius = walkerDiameter/2, radius = this.gate.radius;
    const lip = radius + this.gate.contact.wallHalfThickness + bodyRadius;
    const width = 2 * (this.gate.entryHalfGap - Math.asin(bodyRadius/radius));
    const count = Math.max(1, Math.floor(lip * width / rowPitch));
    const managers = this.traffic.managerClearance;
    if (lip === this.laneLip && width === this.laneWidth && managers?.centers === this.managerCenters) return;
    this.managerCenters = managers?.centers;
    this.laneLip = lip; this.laneWidth = width;
    this.ground.clear(lip, this.traffic.managerClearance);
    this.egress.refreshReturns(this.returnSpot);
    if (this.lanes.length !== count) {
      this.lanes.length = 0;
      this.occupants=new Float32Array(count); this.density=new Float32Array(count); this.sideStep=new Int8Array(count);
      for (let i = 0; i < count; i++) this.lanes.push(new EntranceLane());
      for (const p of this.people) if (p.stage === stages.walk || p.stage === stages.wait) this.joinApproach(p);
    }
    for (let i=0; i<count; i++) {
      const lane=this.lanes[i];
      for (let k=0; k<2*count; k++) {
        const column=i+(k%2 ? 1 : -1)*Math.ceil(k/2);
        if (column<0 || column>=count) continue;
        const a=ENTRY_ANGLE+((column+.5)/count-.5)*width;
        const x=lip*Math.cos(a), z=lip*Math.sin(a);
        if (!k) { lane.x=x; lane.z=z; }
        if (this.ground.canStand(x,z)) { lane.x=x; lane.z=z; break; }
      }
    }
    this.packed?.layout(this.ground, this.lanes);
  }

  private openSide() {
    const load=this.occupants, density=this.density;
    for (let i=0;i<load.length;i++) {
      let count=0;
      const left=Math.max(0,i-2),right=Math.min(i+2,load.length-1);
      for(let j=left;j<=right;j++) count+=load[j];
      density[i]=count/(right-left+1);
    }
    for(let i=0;i<load.length;i++) {
      let best=density[i]-.6;
      this.sideStep[i]=0;
      for(let j=Math.max(0,i-9);j<=Math.min(i+9,load.length-1);j++) {
        const cost=density[j]+.18*Math.abs(j-i);
        if(cost<best) { best=cost; this.sideStep[i]=j-i; }
      }
    }
    load.fill(0);
  }

  private advanceApproach() {
    const lip = this.laneLip, band = lip + entryPressureDepth;
    const entryPace = this.traffic.approachPace;
    this.near = 0;
    this.openSide();
    this.candidates.length = 0;
    for (let i = 0; i < this.lanes.length; i++) {
      const lane = this.lanes[i];
      if (!lane.people.length) continue;
      for (const p of lane.people) {
        const b = p.body;
        const radiusSq = b.x*b.x+b.z*b.z, near = radiusSq < band*band;
        if (near) this.near++;
        b.atDoor = radiusSq < (lip+.12)**2;
        b.stride = Math.min(9, p.speed*this.run.walkSpeed*(near ? entryPace : 1)) * this.lastDt;
        // Resting rows retain their full bodies in the contact grid. A changed
        // target, a moving neighbour or a staggered probe restarts their walk.
        let goalX=lane.x, goalZ=lane.z;
        const offset=near ? Math.atan2(b.z,b.x)-ENTRY_ANGLE : Infinity;
        if (Math.abs(offset)<this.laneWidth*.5) {
          // Inside the physical entrance, follow the person ahead into the
          // opening. A reservation farther back cannot hold an empty lip.
          const radial=Math.sqrt(radiusSq), scale=lip/radial;
          goalX=b.x*scale; goalZ=b.z*scale;
          const column=Math.min(this.lanes.length-1,Math.floor((offset/this.laneWidth+.5)*this.lanes.length));
          this.occupants[column]++;
          const depth=radial-lip;
          if (this.sideStep[column] && depth>.7) {
            const sideways=clamp(this.sideStep[column]*rowPitch,-depth*.9,depth*.9);
            const a=ENTRY_ANGLE+clamp(offset+sideways/lip,-this.laneWidth*.499,this.laneWidth*.499);
            goalX=lip*Math.cos(a); goalZ=lip*Math.sin(a);
          }
        }
        const changed = (b.targetX-goalX)**2+(b.targetZ-goalZ)**2 > .18**2;
        if (changed || near) b.quietSeconds=0;
        else if (b.sleeping && (this.frame+p.serial)%15 === 0) b.quietSeconds=.30;
        b.targetX=goalX; b.targetZ=goalZ;
        b.sleeping=b.quietSeconds>.35;
        if (!b.sleeping) this.ground.steer(b, goalX, goalZ);
        if (p.stage === stages.walk) {
          p.stillTime = b.speed < .12 ? p.stillTime+this.lastDt : 0;
          if ((b.x-goalX)**2+(b.z-goalZ)**2 < .65**2 || p.stillTime > .55) {
            p.stage = stages.wait;
            this.waiting++;
          }
        }
        if (near && (p.appearedAt<0 || this.seconds-p.appearedAt>=Math.max(.6,p.emergeSeconds)) &&
            Math.abs(offset) < this.laneWidth * .5 + .01) this.candidates.push(p);
      }
    }
    this.board();
    this.pavement.resetObstacles();
    this.egress.claimPavement(this.pavement,this.lastDt,this.lastPaceStep);
    for (const person of this.traffic.people) {
      if (person.tumble || person.state === 'leaving') continue;
      const r2 = person.x*person.x + person.z*person.z;
      if (r2 > (lip-.7)**2 && r2 < (lip+entryPressureDepth+.44)**2) this.pavement.obstacle(person.x,person.z);
    }
    this.pavement.step(this.lastDt, lip, this.clearObstacles);
  }

  private readonly clearObstacles = (b: PavementBody) => {
    this.traffic.managerClearance?.detour(b, b.previousX, b.previousZ, b.goalX, b.goalZ);
    this.ground.slide(b);
  };

  private handoff(p: Passenger, b: PavementBody, vx: number, vz: number) {
    if (this.restore?.reserved.has(p)) return;
    // World steps DoorTraffic later in this same tick. Its first pose is
    // the exact ending pose of the previous tick on the pavement.
    const wheel = this.traffic.tryEnterWheel(p.station,b.x,b.z,vx,vz,b.endPhase,b.yaw,p.speed/1.35,true);
    if (wheel) wheel.fare = p.fare;
    return wheel;
  }

  private board() {
    if (!this.candidates.length) return;
    this.traffic.prepareWheelApproach(this.gate);
    for (const p of this.candidates) {
      const b = p.body;
      if (!this.handoff(p, b, (b.x-b.previousX)/this.lastDt, (b.z-b.previousZ)/this.lastDt)) continue;
      this.near--;
      this.removeWalker(p);
    }
  }

  private beamPosition(p: Passenger, stationCrowds: boolean) {
    if (p.stage === stages.emerge || p.stage === stages.resting) {
      if (!stationCrowds || (p.stage === stages.emerge && !p.walkingToRest && !p.wadingAshore && !p.swim &&
          (p.body.y < -.4 || (p.path && this.places[p.station].hit(p.body.x, p.body.z, 0))))) return;
    }
    if (p.emergeSeconds && this.renderTime < p.appearedAt + p.emergeSeconds) {
      this.place(p);
      return p.scale > .001 ? p : undefined;
    }
    return p.body;
  }

  setArrivalDiversion(handler: (() => number | null) | null) { this.onStationArrival = handler; }

  hitsDiverted(x: number, y: number, height: number, camera: Camera) {
    if (!this.diversion?.count) return false;
    const tap = new PassengerTap(x, y, height, camera, this.gate.offsetX, this.gate.offsetZ);
    return tap.hitsDiverted(this.diversion.members, this, this.egress.streams, this.viewAlpha, this.lastDt);
  }

  private diversions() {
    return this.diversion ??= new CrowdDiversion<Passenger>(p => {
      if (this.restore?.reserved.has(p)) return;
      // The packed body has already reached a reserved landing while the visible rider is still on the vehicle.
      if (p.appearedAt >= 0 && this.renderTime < p.appearedAt + Math.max(.04, p.emergeSeconds)) return;
      if (!this.beamPosition(p, true)) return;
      this.place(p);
      return p.scale > .001 ? p : undefined;
    }, (source, at, radius, out) => {
      if (!this.packed) {
        // The small JS simulation switches to the packed street at 768 passengers.
        for (const p of this.people) out.push(p);
        return;
      }
      this.packed.neighbors(at.x, at.z, radius, out, this.viewAlpha);
      this.sleepers?.nearbyParked(at.x, at.z, radius, out);
      // Station exits can overlap the street. Their consecutive arrivals share a doorway.
      // Bound this sample even for exceptionally large groups leaving a single vehicle.
      for (const stream of this.egress.streams) {
        const first = Math.floor(Math.random() * stream.length);
        for (let i = 0; i < Math.min(stream.length, 24); i++) out.push(stream[(first+i)%stream.length]);
      }
      // Overflow figures may still be moving between the doorway and their reserved pavement.
      // Nearby members of the same release supply candidates at their drawn positions.
      const count = this.people.length;
      const reach = Math.min(12, count - 1);
      for (let i = -reach; i <= reach; i++) out.push(this.people[(source.index + i + count) % count]);
    }, p => {
      this.diversionRevision++;
      if (p.diversionTone) this.startWandering(p);
      else if (p.packedSlot >= 0) this.packed?.appearanceChanged(p);
    });
  }

  divertOne(color: number) {
    if (this.restore) return this.divertNextRestored(color);
    if (!this.people.length) return false;
    return this.diversions().divertOne(this.people, Math.floor(Math.random() * this.people.length), color);
  }

  divertNextRestored(color: number) {
    if (!this.restore) return false;
    const p = this.restore.take();
    if (!this.restore.remaining) this.restore = undefined;
    return p ? this.diversions().divertPassenger(p, color) : false;
  }

  restoreDiverted(loads: DivertedLoads) {
    const restore = new DiversionRestore(loads);
    if (restore.remaining) for (const p of this.people) if (!p.diversionTone) restore.reserve(p);
    this.restore = restore.remaining ? restore : undefined;
  }

  divertedLoads(): DivertedLoads {
    const loads = this.restore?.loads() ?? { unpaid: this.places.map(() => 0), resting: this.places.map(() => 0) };
    if (this.diversion) for (const p of this.diversion.members) (p.restSpot ? loads.resting : loads.unpaid)[p.station]++;
    return loads;
  }

  private startWandering(p: Passenger, arrived = false) {
    if (p.stage === stages.diverted || p.wadingAshore) return;
    if (p.restSpot?.shore && (p.stage === stages.resting || p.walkingToRest) && p.body.y < 0) {
      const parked = p.stage === stages.resting;
      if (parked) this.sleepers!.unpark(p.station, p);
      this.egress.wadeAshore(p, p.restSpot.shore, parked);
      p.stage = stages.emerge;
      return;
    }
    if (p.stage === stages.emerge && !arrived) {
      // Stay on the stairs or gangway until the authored route reaches walkable ground.
      if (!p.walkingToRest) return;
      this.egress.remove(p);
    }
    if (p.stage === stages.resting) this.sleepers!.unpark(p.station, p);
    if (p.stage === stages.walk || p.stage === stages.wait) {
      if (p.packedSlot >= 0) this.packed!.read(p);
      this.leaveStreet(p);
    }
    this.wander ??= new PavementWander(this.places);
    p.startWandering(this.wandering);
  }

  private stopWandering(p: Passenger) {
    p.leaveWanderingGroup(this.wandering);
    this.wander!.forget(p);
  }

  divertNearby(radius: number, limit: number) { return this.diversion?.divertNearby(radius, limit, this.seconds) ?? 0; }

  private readonly returnSpot = (p: Passenger) => this.sleepers!.returnSpot(this.places[p.station], p.restSpot!, this.ground, this.laneLip);

  releaseDiverted() {
    this.restore = undefined;
    this.diversion?.clear();
    while (this.wandering.length) {
      const p = this.wandering[this.wandering.length-1];
      this.stopWandering(p);
      if (p.restSpot) {
        p.stage = stages.emerge;
        p.restSpot = this.returnSpot(p);
        this.egress.returnToRest(p, this.ground);
      } else this.startWalk(p);
    }
  }

  target(out: {x:number; z:number}, nearest=false, stationCrowds=false) {
    if (!this.people.length) return false;
    const first = nearest ? 0 : Math.floor(this.random()*this.people.length);
    let selected:Passenger | undefined, distance=Infinity;
    for (let i=0; i<this.people.length; i++) {
      const p = this.people[(first+i)%this.people.length];
      const position = this.beamPosition(p, stationCrowds);
      if (!position) continue;
      if (!nearest) { selected=p; break; }
      const squared=(position.x-out.x)**2+(position.z-out.z)**2;
      if (squared<distance) { selected=p; distance=squared; }
    }
    if (!selected) return false;
    const position = this.beamPosition(selected, stationCrowds)!;
    out.x = position.x; out.z = position.z;
    return true;
  }

  removeInBeam(ax:number, az:number, bx:number, bz:number, radius:number, limit:number, lost:(slot:number, resting:boolean)=>void, stationCrowds=false) {
    const dx=bx-ax, dz=bz-az, length=Math.max(.0001, dx*dx+dz*dz);
    let hits=0;
    for (let i=this.people.length-1; i>=0 && hits<limit; i--) {
      const p=this.people[i];
      const position = this.beamPosition(p, stationCrowds);
      if (!position) continue;
      const x=position.x-ax, z=position.z-az;
      const t=clamp((x*dx+z*dz)/length,0,1);
      if ((x-t*dx)**2+(z-t*dz)**2 > radius*radius) continue;
      lost(p.station, !!p.restSpot);
      this.removeWalker(p);
      hits++;
    }
    return hits;
  }

  private removeWalker(p: Passenger) {
    this.restore?.remove(p);
    this.diversion?.remove(p);
    if (p.restSpot) this.sleepers!.remove(p.station, p);
    else this.unpaidByStation[p.station]--;
    if (p.stage === stages.emerge) this.egress.remove(p);
    else if (p.stage === stages.diverted) this.stopWandering(p);
    else if (p.stage !== stages.resting) this.leaveStreet(p);
    const last = this.people.pop()!;
    if (p !== last) { this.people[p.index] = last; last.index = p.index; }
    this.pool.push(p);
  }

  private leaveStreet(p: Passenger) {
    if (this.packed) {
      this.packed.remove(p);
      p.packed = undefined;
    } else {
      this.leaveApproach(p);
      this.pavement.remove(p.body);
      if (p.stage === stages.wait) this.waiting--;
    }
  }

  private readonly boardPacked = (people: Passenger[]) => {
    let waiting = 0, prepared = false;
    for (const p of people) {
      if (p.packedSlot < 0) continue;
      if (p.appearedAt < 0 || this.seconds-p.appearedAt >= Math.max(.6,p.emergeSeconds)) {
        if (!prepared) {
          this.traffic.prepareWheelApproach(this.gate);
          prepared = true;
        }
        const b = p.body;
        if (this.handoff(p, b, b.vx, b.vz)) {
          this.removeWalker(p);
          continue;
        }
      }
      people[waiting++] = p;
    }
    // The next five ticks retry only walkers who still need the handoff.
    people.length = waiting;
  };

  private readonly packedObstacles = () => {
    const floor = this.packed!, lip = this.laneLip;
    this.egress.claimPavement(floor,this.lastDt,this.lastPaceStep);
    for (const p of this.traffic.people) {
      if (p.tumble || p.state === 'leaving') continue;
      const squared = p.x*p.x+p.z*p.z;
      if (squared > (lip-.3)**2 && squared < (lip+entryPressureDepth+.9)**2) floor.obstacle(p.x,p.z);
    }
  };

  private restoreLocalBodies() {
    const packed = this.packed!;
    packed.dispose();
    this.packed = undefined;
    this.pavement = new PavementBodies();
    this.waiting = 0;
    for (const p of this.people) {
      if (p.packedSlot < 0) continue;
      const b = packed.read(p);
      p.packed = undefined; p.packedSlot = -1;
      this.pavement.add(b,b.x,b.z);
      b.phase = b.endPhase; b.previousYaw = b.yaw;
      b.previousGaitSpeed = b.gaitSpeed;
      p.stage = stages.walk; p.stillTime = 0;
      this.joinApproach(p);
    }
  }

  tick(dt: number) {
    while (this.sinking.length && this.sinking[0].until <= this.renderTime) this.sinking.shift();
    this.seconds += dt; this.lastDt = dt; this.frame++;
    if (this.sleepers) this.sleepers.epoch = this.frame;
    this.diversion?.settleFlashes(this.seconds);
    this.lastPaceStep = dt*this.run.walkSpeed;
    if (this.packed && this.people.length < 384) this.restoreLocalBodies();
    if (!this.people.length || this.people.length === this.sleepers?.parkedCount) { this.near = this.waiting = 0; return; }
    this.syncApproach();
    for (const p of this.wandering) this.wander!.step(p, dt, this.seconds, this.ground, this.laneLip, this.gate.contact);
    if (this.packed) {
      this.packed.tick(dt,this.laneLip,this.laneWidth,this.run.walkSpeed,this.boardPacked,this.packedObstacles,this.traffic.approachPace);
      this.near = this.packed.near; this.waiting = this.packed.waiting;
    } else this.advanceApproach();
    this.egress.step(dt,this.lastPaceStep,this.floor,this.startWalk,this.traffic.managerClearance);
  }

  prepareView(alpha: number) { this.viewAlpha = alpha; }

  skipDrawing(alpha: number) {
    // Event taps and beam hits still use the interpolated passenger positions.
    this.prepareView(alpha);
    if (this.drawn) {
      this.drawn = 0;
      this.visibleByStation.fill(0);
    }
    this.packed?.suspendDrawing();
  }

  place(p: Passenger) { p.place(this.viewAlpha, this.renderTime, this.lastDt); }
}
