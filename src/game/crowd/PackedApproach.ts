import bytes from './native/approachWasm';
import { vipWalkerScale } from './vipAppearance';
import { passengerPalette } from './CrowdDiversion';
import type { EntrancePavement } from './EntranceWalk';
import type { PavementBody } from './PavementBodies';
import type { CrowdVisibility } from './CrowdVisibility';
import { ENTRY_ANGLE } from '../gate/GateContact';

import type { Native, PlanReply, PlanJob, WorkerLayout } from './packedSimulation';
let module: WebAssembly.Module | undefined;
const parts = 2;
const period = parts*2 + 2;

export interface PackedPassenger {
  fare?: { readonly role: number };
  diversionTone?: number;
  recovering?: boolean;
  packedSlot: number; station: number; localBody: PavementBody;
  phase: number; lane: number; speed: number; appearedAt: number; wakeUntil?: number;
}

/** One packed position per walking passenger. Only a person at the wheel
 * or a gameplay query needs a JavaScript pose between simulation steps. */
export class PackedApproach<T extends PackedPassenger> {
  private readonly api: Native;
  private readonly sim: number;
  private readonly plan: number;
  private poseValues?: Float32Array;
  private worker?: Worker;
  private response?: PlanReply;
  private task = 0;
  private inFlight = false;
  private buffer?: ArrayBuffer;
  private previousStart?: number;
  private remoteJob?: PlanJob;
  private obstaclePositions: number[] = [];
  private elapsed = 0;
  private planned = false;
  private drawCount = 0;
  private refreshDraw = true;
  private retiredSincePlan = 0;
  get pendingDrawSlots() { return this.refreshDraw ? 0 : this.retiredSincePlan; }
  private readonly retiredDrawSlots: number[] = [];
  private readonly changedAppearance = new Set<T>();
  private readonly appearanceRows: number[] = [];
  private viewRevision = -1;
  private viewX = NaN;
  private viewZ = NaN;
  private interval = period / 60;
  private readonly people: T[] = [];
  private readonly boarding: T[] = [];
  near = 0;
  waiting = 0;

  constructor() {
    module ??= new WebAssembly.Module(Uint8Array.from(atob(bytes), c => c.charCodeAt(0)));
    this.api = new WebAssembly.Instance(module).exports as unknown as Native;
    this.sim = this.api.create(); this.plan = this.api.create();
    if (typeof Worker !== 'undefined') {
      this.worker = new Worker(new URL('./approachWorker.ts',import.meta.url), {type:'module'});
      this.worker.onmessage = ({data}: MessageEvent<PlanReply>) => {
        this.inFlight = false;
        if (data.id === this.task) this.response = data;
        else this.buffer = data.buffer;
      };
      this.worker.onerror = () => { this.dispose(); };
      this.worker.postMessage(module);
    }
  }

  dispose() {
    this.worker?.terminate(); this.worker = undefined; this.inFlight = false;
  }

  private floats(ptr: number, count: number) { return new Float32Array(this.api.memory.buffer, ptr, count); }
  private ints(ptr: number, count: number) { return new Uint32Array(this.api.memory.buffer, ptr, count); }

  layout(ground: EntrancePavement, lanes: readonly { x: number; z: number }[]) {
    if (this.planned) this.api.rebase(this.sim,this.alpha(),this.interval);
    this.refreshDraw = true;
    this.boarding.length = 0;
    const map = ground.walkingField(lanes);
    const ptr = this.api.layout(this.plan, map.left, map.top, map.width, map.height);
    new Uint8Array(this.api.memory.buffer, ptr, map.cells.length).set(map.cells);
    const positions = this.floats(this.api.set_lanes(this.plan, lanes.length), 2 * lanes.length);
    for (let i = 0; i < lanes.length; i++) {
      positions[i*2] = lanes[i].x; positions[i*2+1] = lanes[i].z;
    }
    this.task++; this.response = undefined; this.remoteJob = undefined;
    this.worker?.postMessage({...map,lanes:positions.slice()} satisfies WorkerLayout);
    this.planned = false; this.elapsed = 0;
  }

  add(p: T) {
    const b = p.localBody;
    // The existing appearance timestamp drives both effects. Values below -1 denote a
    // full-size waking rider; -1 means fully visible and nonnegative times grow arrivals in.
    const appearance = p.wakeUntil ? -1 - p.wakeUntil : p.appearedAt;
    p.packedSlot = this.api.add(this.sim, b.x, b.z, b.yaw, b.endPhase, p.speed, p.lane, p.station, appearance);
    this.people.push(p);
  }

  remove(p: T) {
    this.changedAppearance.delete(p);
    const row = this.api.remove(this.sim, p.packedSlot);
    if (row >= 0) { this.retiredDrawSlots.push(row); this.retiredSincePlan++; }
    const last = this.people.pop()!;
    if (last !== p) { this.people[p.packedSlot] = last; last.packedSlot = p.packedSlot; }
    p.packedSlot = -1;
  }

  private alpha(view = 1) { return Math.min(1, Math.max(0, (this.elapsed - 1 + view) / period)); }

  read(p: T, view = 1) {
    const b = p.localBody;
    const ptr = this.api.pose(this.sim, p.packedSlot, this.alpha(view), this.interval);
    // The kernel reuses one pose per simulation. Growing WASM memory replaces its buffer.
    if (!this.poseValues || this.poseValues.buffer !== this.api.memory.buffer) this.poseValues = this.floats(ptr,10);
    const values = this.poseValues;
    b.x = values[0]; b.z = values[1]; b.yaw = values[2]; b.endPhase = values[3];
    b.speed = values[4]; b.gaitSpeed = values[5]; b.vx = values[6]; b.vz = values[7];
    b.previousX = b.x - b.vx * this.interval / period;
    b.previousZ = b.z - b.vz * this.interval / period;
    return b;
  }

  neighbors(x: number, z: number, radius: number, out: Pick<T[], 'push'>, view: number) {
    const n = this.api.neighbors(this.sim, x, z, radius, this.alpha(view));
    const ids = this.ints(this.api.neighbor_ids(this.sim), n);
    for (const id of ids) out.push(this.people[id]);
  }

  appearanceChanged(p: T) {
    if (this.viewRevision >= 0) this.changedAppearance.add(p);
  }

  roomAt(x: number, z: number, px = x, pz = z, spacing = .445) {
    return !!this.api.room(this.sim, x, z, px, pz, spacing, this.alpha());
  }
  obstacle(x: number, z: number) {
    this.api.obstacle(this.plan,x,z);
    this.obstaclePositions.push(x,z);
  }

  private finishRemote() {
    const job = this.remoteJob;
    if (!job) return;
    const api = this.api, result = this.response;
    if (result && result.id === job.id) {
      const ptr = api.resize_agents(this.plan,result.count), size = result.count*api.agent_size();
      new Uint8Array(api.memory.buffer,ptr,size).set(new Uint8Array(result.buffer,0,size));
      api.counters(this.plan,result.near,result.waiting);
      this.buffer = result.buffer; this.response = undefined;
    } else {
      // Browsers may suspend a worker, and tools can advance many ticks in one
      // call. Complete that same snapshot locally before publishing its poses.
      api.prepare_snapshot(this.plan);
      api.predict(this.plan,job.interval,job.lip,job.width,job.entry,job.speed,job.entryPace);
      api.relax(this.plan,0,0,1); api.relax(this.plan,1,0,1); api.finish(this.plan,job.interval,job.lip,0,1);
    }
    this.remoteJob = undefined;
  }

  tick(dt: number, lip: number, width: number, walkSpeed: number,
    board: (people: T[]) => void, obstacles: () => void, entryPace = 1) {
    const api = this.api;
    if (this.elapsed === period) this.elapsed = 0;
    if (!this.elapsed) {
      this.finishRemote();
      this.refreshDraw = true;
      if (this.planned) api.commit(this.sim,this.plan,lip,width,ENTRY_ANGLE);
      const ids = this.ints(api.doors(this.sim),api.door_count(this.sim));
      this.boarding.length = 0;
      for (const id of ids) this.boarding.push(this.people[id]);
      this.near = api.nearby(this.sim); this.waiting = api.waiting(this.sim);
      this.interval = period*dt;
      api.snapshot(this.plan,this.sim);
      api.clear_obstacles(this.plan); this.obstaclePositions.length=0; obstacles();
      const now = performance.now();
      this.task++;
      if (this.worker && !this.inFlight && this.previousStart !== undefined && now-this.previousStart >= 650*this.interval) {
        const count = this.people.length, size = count*api.agent_size();
        const buffer = this.buffer && this.buffer.byteLength>=size ? this.buffer : new ArrayBuffer(Math.ceil(size/65536)*65536);
        this.buffer = undefined;
        const ptr = api.resize_agents(this.sim,count);
        new Uint8Array(buffer,0,size).set(new Uint8Array(api.memory.buffer,ptr,size));
        this.remoteJob = { id:this.task,count,buffer,interval:this.interval,lip,width,entry:ENTRY_ANGLE,
          speed:walkSpeed,entryPace,obstacles:this.obstaclePositions };
        this.inFlight=true; this.worker.postMessage(this.remoteJob,[buffer]);
      } else {
        api.prepare_snapshot(this.plan);
        api.predict(this.plan,this.interval,lip,width,ENTRY_ANGLE,walkSpeed,entryPace);
      }
      this.previousStart=now;
      this.planned = true;
    } else if (!this.remoteJob && this.elapsed <= 2*parts) {
      const phase = this.elapsed-1;
      api.relax(this.plan,Math.floor(phase/parts),phase%parts,parts);
    }
    if (!this.remoteJob && this.elapsed > parts) api.finish(this.plan,this.interval,lip,this.elapsed-parts-1,parts+1);
    this.elapsed++;
    board(this.boarding);
  }

  suspendDrawing() {
    if (this.viewRevision < 0) return;
    this.api.suspend_draw(this.sim);
    this.changedAppearance.clear();
    this.viewRevision = -1;
    this.refreshDraw = true;
    this.retiredDrawSlots.length = 0;
    this.retiredSincePlan = 0;
  }

  draw(visibility: CrowdVisibility, ox: number, oz: number, alpha: number, now: number,
    positions: Float32Array, motion: Float32Array, gait: Float32Array, visibleByStation: number[], refresh: boolean, drawOwners?: T[]) {
    const api = this.api, sim = this.sim;
    if (refresh || this.viewRevision !== visibility.revision || ox !== this.viewX || oz !== this.viewZ) {
      this.refreshDraw = true;
      visibility.writePlanes(this.floats(api.planes(sim), 24), vipWalkerScale);
      this.viewRevision = visibility.revision;
      this.viewX = ox; this.viewZ = oz;
    }
    // A handoff hides only its former street instance. The following plan compacts
    // those rows. Arrivals can append even if live simulation slots have swapped.
    const start = this.refreshDraw ? 0 : this.drawCount;
    const n = api.draw_plan(sim, Number(this.refreshDraw), now, this.interval, ox, oz);
    let dirtyStart = n, dirtyEnd = 0;
    if (!this.refreshDraw) for (const row of this.retiredDrawSlots) {
      gait[row*4+3] = 1;
      dirtyStart = Math.min(dirtyStart,row);
      dirtyEnd = Math.max(dirtyEnd,row+1);
    }
    this.retiredDrawSlots.length = 0;
    if (this.refreshDraw) this.retiredSincePlan = 0;
    if (drawOwners) drawOwners.length = n;
    if (n > start) {
      const offset = start * 4, length = (n - start) * 4;
      positions.set(this.floats(api.placement(sim) + offset*4, length), offset);
      motion.set(this.floats(api.motion(sim) + offset*4, length), offset);
      gait.set(this.floats(api.gait(sim) + offset*4, length), offset);
      // The kernel assigns rows after culling. Read the live owner's fare here because
      // the station may attach it after add(). Existing rows retain their published role.
      const ids = this.ints(api.draw_ids(sim) + start * 4, n - start);
      for (let i = 0; i < ids.length; i++) {
        const p = this.people[ids[i]];
        if (drawOwners) drawOwners[start + i] = p;
        gait[(start + i) * 4 + 3] += 2 * passengerPalette(p);
      }
      dirtyStart = Math.min(dirtyStart,start);
      dirtyEnd = n;
    }
    this.appearanceRows.length = 0;
    for (const p of this.changedAppearance) {
      const row = api.draw_row(sim, p.packedSlot);
      if (row < 0 || row >= start) continue;
      const offset = row * 4 + 3;
      const previous = gait[offset];
      // Flood hides submerged street rows in the swim batch and packs the dry road height in the fraction.
      const encoded = previous < 0 ? -1-previous : previous;
      const paint = encoded % 2 + 2 * passengerPalette(p);
      gait[offset] = previous < 0 ? -1-paint : paint;
      if (this.changedAppearance.size <= 32) this.appearanceRows.push(row);
      else {
        dirtyStart = Math.min(dirtyStart, row);
        dirtyEnd = Math.max(dirtyEnd, row + 1);
      }
    }
    this.changedAppearance.clear();
    this.drawCount = n;
    this.refreshDraw = false;
    const blend = this.alpha(alpha);
    const visible = api.count_visible(sim, blend, now, ox, oz);
    const counts = this.ints(api.by_station(sim), api.station_count(sim));
    for (let i=0; i<counts.length; i++) visibleByStation[i] = counts[i];
    return {start, count:this.drawCount, visible, blend, dirtyStart, dirtyEnd, appearanceRows: this.appearanceRows};
  }
}
