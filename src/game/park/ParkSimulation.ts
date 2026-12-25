import { BigNumber } from '../../game-data/BigNumber';
import { parkAttractions, parkAttraction, parkLayout } from './ParkCatalog';
import { ParkGate } from './ParkGate';
import type { SceneSettings } from '../settings';
import { ParkNavigation } from './ParkNavigation';
import { ParkCrowdSpacing } from './ParkCrowdSpacing';
import { canBoardRide, completedRide, parkRideModes, rideEntranceClear, sampleParkRidePose, updateRideMechanics } from './ParkRideBehaviors';
import type { ParkPose, ParkRideRuntime, ParkVisitor } from './ParkTypes';

export interface ParkSimulationCallbacks { onInteraction?(attractionId: number, visitorId: number): void }
const TAU = Math.PI * 2;

/** Rendering-independent park loop. Every logical rescued visitor remains represented. */
export class ParkSimulation {
  readonly visitors: ParkVisitor[] = [];
  readonly rides: ParkRideRuntime[] = parkAttractions.map(definition => ({
    definition, id: definition.id, operational: false, phase: 'loading', clock: 0, elapsed: 0,
    progress: 0, angle: 0, occupied: 0, slots: new Int32Array(definition.capacity).fill(-1),
    queue: new Int32Array(0), queueCount: 0, stationSlot: 0, stationary: true,
  }));
  readonly operationalIds: number[] = [];
  readonly navigation: ParkNavigation;
  private readonly spacing = new ParkCrowdSpacing();
  readonly gate: ParkGate;
  get gateAngle() { return this.gate.door.angle; }
  get gateTurning() { return this.gate.door.angularSpeed > .001; }
  elapsed = 0;
  private readonly pendingHappiness = new BigNumber();
  private readonly pose: ParkPose = { x: 0, y: 0, z: 0, yaw: 0, animation: 'idle', animationTime: 0 };
  private gateQueue = new Int32Array(0);
  private gateQueueCount = 0;
  private totalInteractions = 0;
  private revision = 0;

  constructor(private readonly callbacks: ParkSimulationCallbacks = {}, settings?: SceneSettings) {
    this.gate = new ParkGate(settings);
    this.navigation = new ParkNavigation(this.gate.divider, this.gate.rightWall);
  }

  setPopulation(count: number) {
    if (!Number.isSafeInteger(count) || count < 0) throw Error('Invalid park population');
    if (count === this.visitors.length) return;
    if (count < this.visitors.length) {
      for (const ride of this.rides) {
        for (let s = 0; s < ride.slots.length; s++) if (ride.slots[s] >= count) { ride.slots[s] = -1; ride.occupied--; }
        let kept = 0;
        for (let i = 0; i < ride.queueCount; i++) if (ride.queue[i] < count) ride.queue[kept++] = ride.queue[i];
        ride.queueCount = kept;
      }
      let kept = 0;
      for (let i = 0; i < this.gateQueueCount; i++) if (this.gateQueue[i] < count) this.gateQueue[kept++] = this.gateQueue[i];
      this.gateQueueCount = kept;
      this.visitors.length = count;
      this.gate.trimPopulation(count);
    }
    for (const ride of this.rides) if (ride.queue.length < count) {
      const queue = new Int32Array(count); queue.set(ride.queue); ride.queue = queue;
    }
    if (this.gateQueue.length < count) { const queue = new Int32Array(count); queue.set(this.gateQueue); this.gateQueue = queue; }
    this.spacing.resize(count);
    for (let i = 0; i < this.visitors.length; i++) if (this.visitors[i].phase === 'gateQueue') this.visitors[i].queueIndex = -1;
    const initial = this.visitors.length;
    for (let id = initial; id < count; id++) {
      const v: ParkVisitor = {
        id, x: parkLayout.start.x + (id % 6 - 2.5) * .68, y: 0,
        z: parkLayout.start.z + Math.floor(id / 6) * .68, yaw: Math.PI,
        animation: 'idle', animationTime: id * .37, phase: 'idle', rideId: 0, slot: -1,
        progress: 0, walking: false, loopCount: 0, interactions: 0, elapsed: 0,
        rideStartAngle: 0, path: new Float64Array(128), pathCount: 0, pathIndex: 0,
        targetX: 0, targetZ: 0, boardingStage: 0, queueIndex: -1, rewardGiven: false,
      };
      this.visitors.push(v);
      if (this.operationalIds.length) this.enqueue(v, this.operationalIds[0]);
    }
    this.revision++;
  }

  setOperational(ids: readonly number[]) {
    let changed = ids.length !== this.operationalIds.length;
    for (let i = 0; i < ids.length; i++) {
      parkAttraction(ids[i]);
      if (i && ids[i] <= ids[i - 1]) throw Error('Park operational attractions must be unique and ordered');
      if (ids[i] !== this.operationalIds[i]) changed = true;
    }
    if (!changed) return;
    this.operationalIds.length = 0;
    for (let i = 0; i < ids.length; i++) this.operationalIds.push(ids[i]);
    for (const ride of this.rides) ride.operational = ids.includes(ride.id);
    this.navigation.rebuild(ids);
    for (const ride of this.rides) if (!ride.operational) {
      for (let q = 0; q < ride.queueCount; q++) this.visitors[ride.queue[q]].phase = 'idle';
      ride.queueCount = 0;
      for (let s = 0; s < ride.slots.length; s++) if (ride.slots[s] >= 0) {
        const v = this.visitors[ride.slots[s]];
        v.rewardGiven = true; v.phase = 'exiting'; this.exitTarget(v, ride);
      }
    }
    for (let i = 0; i < this.visitors.length; i++) {
      const v = this.visitors[i];
      if (v.phase === 'idle' && ids.length) this.enqueue(v, ids[0]);
      // Existing travellers keep their coordinates. Only their remaining route is replanned.
      if (v.phase === 'queue') v.queueIndex = -1;
      if (v.phase === 'gateQueue') v.queueIndex = -1;
      if (v.phase === 'returning' || v.phase === 'gateQueue') {
        const next = this.nextRide(v.rideId);
        if (next) this.enqueue(v, next);
        else if (v.phase === 'returning') this.beginReturn(v);
      }
    }
    let kept = 0;
    for (let q = 0; q < this.gateQueueCount; q++) {
      const id = this.gateQueue[q];
      if (this.visitors[id].phase === 'gateQueue') this.gateQueue[kept++] = id;
    }
    this.gateQueueCount = kept;
    this.revision++;
  }

  /** Same sampled, forward-only hand crank as the original campaign door. */
  rotateGate(deltaRadians: number, seconds = 1 / 60) { return this.gate.crank(deltaRadians, seconds); }

  consumeHappiness(out: BigNumber) { out.set(this.pendingHappiness); this.pendingHappiness.set(BigNumber.ZERO); return out; }

  update(dt: number) {
    if (!Number.isFinite(dt) || dt < 0) throw Error('Invalid park time step');
    // Fixed-size substeps preserve boarding and gate transitions after irregular display frames.
    let remaining = Math.min(dt, .5);
    while (remaining > 0) { const step = Math.min(remaining, 1 / 30); this.step(step); remaining -= step; }
  }

  private step(dt: number) {
    this.elapsed += dt;
    this.spacing.rebuild(this.visitors);
    this.gate.update(dt, this.visitors, this.leaveGate);
    for (let i = 0; i < this.rides.length; i++) {
      const ride = this.rides[i];
      updateRideMechanics(ride, this.visitors, dt);
      this.updateQueue(ride);
      this.admit(ride);
    }
    for (let q = 0; q < this.gateQueueCount; q++) {
      const v = this.visitors[this.gateQueue[q]];
      const spacing = parkLayout.visitorRadius * 4 + .12;
      const maxRows = Math.max(4, Math.floor((parkLayout.gate.z - parkLayout.gateRadius - 1.4 - this.navigation.returnZ) / spacing));
      const columns = Math.max(3, Math.ceil(this.visitors.length / maxRows));
      const row = Math.floor(q / columns), column = row % 2 ? columns - 1 - q % columns : q % columns;
      const x = parkLayout.gate.x + column * spacing, z = parkLayout.gate.z - parkLayout.gateRadius - .4 - row * spacing;
      if (v.queueIndex !== q) { v.queueIndex = q; this.plan(v, x, z); }
    }
    this.gate.prepareIntake();
    while (this.gateQueueCount) {
      const v = this.visitors[this.gateQueue[0]];
      if (v.pathIndex < v.pathCount || !this.gate.enter(v)) break;
      this.gateQueue.copyWithin(0, 1, this.gateQueueCount--);
    }
    for (let i = 0; i < this.visitors.length; i++) this.updateVisitor(this.visitors[i], dt);
  }

  private updateQueue(ride: ParkRideRuntime) {
    const a = ride.definition, queue = a.queue;
    const spacing = queue.spacing;
    for (let q = 0; q < ride.queueCount; q++) {
      const v = this.visitors[ride.queue[q]];
      const headAtLeft = a.entry.x < queue.origin.x - (queue.columns - 1) * spacing / 2;
      let row: number, column: number;
      const block = queue.columns * queue.rows;
      if (q < block) {
        row = Math.floor(q / queue.columns);
        const reverse = row % 2 === 0 ? headAtLeft : !headAtLeft;
        column = reverse ? queue.columns - 1 - q % queue.columns : q % queue.columns;
      } else {
        // Overflow expands onto open outer ground, never into the next attraction's queue.
        const extra = q - block, extraColumn = Math.floor(extra / queue.rows);
        column = queue.columns + extraColumn;
        row = extraColumn % 2 === 0 ? queue.rows - 1 - extra % queue.rows : extra % queue.rows;
      }
      const x = a.position.x + queue.origin.x - column * spacing;
      const z = a.position.z + queue.origin.z + row * spacing;
      if (v.queueIndex !== q) { v.queueIndex = q; this.plan(v, x, z); }
    }
  }

  private admit(ride: ParkRideRuntime) {
    if (!ride.operational || !ride.queueCount) return;
    for (let slot = 0; slot < ride.slots.length && ride.queueCount; slot++) {
      if (!canBoardRide(ride, slot)) continue;
      const v = this.visitors[ride.queue[0]];
      if (v.pathIndex < v.pathCount || Math.hypot(v.x - v.targetX, v.z - v.targetZ) > .12) break;
      // The behavior owns whether its moving entrance has enough clearance for the next visitor.
      if (!rideEntranceClear(ride, this.visitors)) break;
      for (let q = 1; q < ride.queueCount; q++) ride.queue[q - 1] = ride.queue[q];
      ride.queueCount--; ride.slots[slot] = v.id; ride.occupied++;
      v.phase = 'boarding'; v.slot = slot; v.elapsed = 0; v.progress = 0;
      v.boardingStage = 0; v.queueIndex = -1; v.rewardGiven = false;
      const a = ride.definition;
      this.plan(v, a.position.x + a.entry.x, a.position.z + a.entry.z);
    }
  }

  private updateVisitor(v: ParkVisitor, dt: number) {
    if (v.phase === 'gate') return;
    v.animationTime += dt; v.walking = false;
    if (v.phase === 'idle') { v.animation = 'idle'; return; }
    if (v.phase === 'queue' || v.phase === 'gateQueue') { this.follow(v, dt); return; }
    if (v.phase === 'returning') {
      if (this.follow(v, dt)) this.enqueueGate(v);
      return;
    }
    if (v.phase === 'gateExit') {
      if (this.follow(v, dt)) {
        v.loopCount++;
        if (this.operationalIds.length) this.enqueue(v, this.operationalIds[0]); else v.phase = 'idle';
      }
      return;
    }
    const ride = this.rides[v.rideId - 1], a = ride.definition;
    if (v.phase === 'boarding') {
      if (v.boardingStage === 0) {
        if (this.follow(v, dt)) { v.boardingStage = 1; v.pathCount = 0; }
        return;
      }
      sampleParkRidePose(a, v.slot, 0, this.pose, ride.angle);
      if (this.move(v, this.pose.x, this.pose.z, this.pose.y, dt)) {
        v.phase = 'riding'; v.elapsed = 0; v.rideStartAngle = ride.angle;
      }
      return;
    }
    if (v.phase === 'riding') {
      const mode = parkRideModes[a.key];
      if (mode === 'independent') v.elapsed += dt;
      else if (mode === 'batch') v.elapsed = ride.elapsed;
      else v.elapsed = (ride.angle - v.rideStartAngle) / TAU * a.interactionDuration;
      v.progress = mode === 'batch' ? ride.progress : Math.min(1, v.elapsed / a.interactionDuration);
      sampleParkRidePose(a, v.slot, v.progress, this.pose, ride.angle);
      v.x = this.pose.x; v.y = this.pose.y; v.z = this.pose.z; v.yaw = this.pose.yaw;
      v.animation = this.pose.animation; v.animationTime = this.pose.animationTime;
      if (completedRide(ride, v)) {
        if (!v.rewardGiven) {
          this.pendingHappiness.add(a.reward).round(); v.rewardGiven = true; v.interactions++; this.totalInteractions++;
          this.callbacks.onInteraction?.(ride.id, v.id);
        }
        v.phase = 'exiting'; this.exitTarget(v, ride);
      }
      return;
    }
    if (v.phase === 'exiting' && this.move(v, v.targetX, v.targetZ, 0, dt, .45)) {
      ride.slots[v.slot] = -1; ride.occupied--; v.slot = -1;
      const next = this.nextRide(v.rideId);
      if (next) this.enqueue(v, next); else this.beginReturn(v);
    }
  }

  private readonly leaveGate = (v: ParkVisitor) => {
    v.phase = 'gateExit';
    this.plan(v, parkLayout.start.x, parkLayout.start.z);
  };

  private nextRide(after: number) {
    for (let i = 0; i < this.operationalIds.length; i++) if (this.operationalIds[i] > after) return this.operationalIds[i];
    return 0;
  }

  private exitTarget(v: ParkVisitor, ride: ParkRideRuntime) {
    v.targetX = ride.definition.position.x + ride.definition.exit.x;
    v.targetZ = ride.definition.position.z + ride.definition.exit.z;
  }

  private enqueue(v: ParkVisitor, id: number) {
    const ride = this.rides[id - 1];
    v.phase = 'queue'; v.rideId = id; v.queueIndex = -1; v.slot = -1;
    ride.queue[ride.queueCount++] = v.id;
  }

  private beginReturn(v: ParkVisitor) {
    v.phase = 'returning'; v.boardingStage = 0;
    this.plan(v, parkLayout.returnX, this.navigation.returnZ);
  }

  private enqueueGate(v: ParkVisitor) {
    v.phase = 'gateQueue'; v.queueIndex = -1;
    this.gateQueue[this.gateQueueCount++] = v.id;
  }

  private plan(v: ParkVisitor, x: number, z: number) {
    v.targetX = x; v.targetZ = z; v.pathIndex = 0;
    v.pathCount = this.navigation.plan(v.x, v.z, x, z, v.path);
  }

  private follow(v: ParkVisitor, dt: number) {
    if (v.pathIndex >= v.pathCount) { v.animation = 'idle'; return true; }
    const i = v.pathIndex * 2;
    if (this.move(v, v.path[i], v.path[i + 1], 0, dt, v.pathIndex + 1 < v.pathCount ? .28 : .06)) v.pathIndex++;
    return v.pathIndex >= v.pathCount;
  }

  private move(v: ParkVisitor, x: number, z: number, y: number, dt: number, arrivalRadius = .04) {
    const dx = x - v.x, dz = z - v.z, dy = y - v.y;
    const distance = Math.hypot(dx, dz, dy), speed = parkLayout.walkingSpeed * (1 + (v.id % 5 - 2) * .025);
    // A shared exit is an area, not a point every departing rider must occupy at once.
    if (distance <= arrivalRadius) return true;
    if (distance <= speed * dt) { v.x = x; v.z = z; v.y = y; return true; }
    this.spacing.constrain(v, v.x + dx / distance * speed * dt, v.z + dz / distance * speed * dt, this.visitors, this.navigation, distance);
    v.x = this.spacing.x; v.z = this.spacing.z; v.y += dy / distance * speed * dt;
    if (Math.abs(dx) + Math.abs(dz) > .001) {
      const angle = Math.atan2(dx, dz), delta = Math.atan2(Math.sin(angle - v.yaw), Math.cos(angle - v.yaw));
      v.yaw += delta * Math.min(1, dt * 9);
    }
    v.animation = 'walk'; v.walking = true;
    return false;
  }

  destroy() { this.gate.destroy(); }

  inspect() {
    const phases: Record<string, number> = {};
    let loops = 0;
    for (const v of this.visitors) { phases[v.phase] = (phases[v.phase] ?? 0) + 1; loops += v.loopCount; }
    return { population: this.visitors.length, operational: [...this.operationalIds], phases,
      interactions: this.totalInteractions, loops, gateQueue: this.gateQueueCount, gatePasses: this.gate.passes, gateInFlight: this.gate.inFlight,
      gateAngle: this.gateAngle, gateSpeed: this.gate.door.angularSpeed, returnConnection: { x: parkLayout.returnX, z: this.navigation.returnZ },
      pendingHappiness: this.pendingHappiness.toSaveString(), revision: this.revision,
      rides: this.rides.map(r => ({ id: r.id, operational: r.operational, occupied: r.occupied,
        capacity: r.slots.length, queued: r.queueCount, phase: r.phase, progress: r.progress })) };
  }
}
