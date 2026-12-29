import type { ParkAttraction, ParkAttractionKey } from './ParkCatalog';
import { chairPositions, dance, poseBounce, poseBumper, poseChair, poseDance, poseFerrisRider, poseSlide, poseTeacup, smooth } from './ParkRideShapes';
import type { ParkPose, ParkRideRuntime, ParkVisitor } from './ParkTypes';

const TAU = Math.PI * 2;
export const parkRideModes: Readonly<Record<ParkAttractionKey, 'independent' | 'batch' | 'indexed'>> = {
  trampoline: 'independent', slide: 'independent', teacups: 'batch', ferris: 'indexed',
  bumper: 'batch', swings: 'batch', stage: 'batch',
};

type Sampler = (a: ParkAttraction, slot: number, t: number, angle: number, out: ParkPose) => void;
const samplers: Readonly<Record<ParkAttractionKey, Sampler>> = {
  trampoline: (_a, slot, t, _angle, p) => poseBounce(slot, t, p),
  slide: (_a, _slot, t, _angle, p) => poseSlide(t, p),
  teacups: (_a, slot, t, _angle, p) => poseTeacup(slot, t, p),
  ferris: (a, slot, _t, angle, p) => poseFerrisRider(slot, angle, a.capacity, p),
  bumper: (_a, slot, t, _angle, p) => poseBumper(slot, t, p),
  swings: (a, slot, t, _angle, p) => poseChair(slot, a.capacity, t, p),
  stage: (_a, slot, _t, angle, p) => poseDance(slot, angle, p),
};

/** Shared poses keep mechanical models and instanced visitors attached to exactly the same seats. */
export function sampleParkRidePose(a: ParkAttraction, slot: number, progress: number, out: ParkPose, angle = progress * TAU) {
  const t = Math.max(0, Math.min(1, progress));
  out.pitch = out.arms = 0; out.floor = .3; out.animation = 'idle';
  out.animationTime = progress * a.interactionDuration;
  samplers[a.key](a, slot, t, angle, out);
  const c = Math.cos(a.facing), s = Math.sin(a.facing), x = out.x, z = out.z;
  out.x = a.position.x + x * c + z * s; out.z = a.position.z - x * s + z * c; out.yaw += a.facing;
}

export function updateRideMechanics(ride: ParkRideRuntime, visitors: readonly ParkVisitor[], dt: number) {
  if (!ride.operational && !ride.occupied) return;
  const mode = parkRideModes[ride.definition.key];
  if (mode === 'indexed') {
    let pause = false;
    for (let s = 0; s < ride.slots.length; s++) {
      const id = ride.slots[s];
      if (id >= 0 && (visitors[id].phase === 'boarding' || visitors[id].phase === 'exiting')) pause = true;
    }
    const segment = ride.definition.interactionDuration / ride.slots.length;
    const hold = segment * .3;
    // Boarding uses the station's dwell time instead of adding a second pause after the hop.
    const remainingHold = Math.max(0, hold - ride.clock % segment);
    ride.clock += pause ? Math.min(dt, remainingHold) : dt;
    const step = Math.floor(ride.clock / segment), time = ride.clock - step * segment;
    ride.stationary = time <= hold + 1e-8;
    ride.stationSlot = (ride.slots.length - step % ride.slots.length) % ride.slots.length;
    ride.angle = (step + smooth(Math.max(0, (time - hold) / (segment - hold)))) * TAU / ride.slots.length;
    ride.progress = (ride.angle / TAU) % 1;
    ride.phase = 'running';
    return;
  }
  ride.clock += dt;
  // The stage fills as a group so all 35 dancers can share a session, on one continuous musical beat.
  if (ride.definition.key === 'stage') ride.angle = ride.clock * dance.bpm / 60;
  if (mode === 'independent') return;
  if (ride.phase === 'loading') {
    let boarding = false;
    for (let s = 0; s < ride.slots.length; s++) if (ride.slots[s] >= 0 && visitors[ride.slots[s]].phase === 'boarding') boarding = true;
    ride.elapsed += dt;
    if (ride.occupied > 0 && !boarding && (ride.occupied === ride.slots.length || ride.elapsed > 2.2)) {
      ride.phase = 'running'; ride.elapsed = 0;
    }
  } else if (ride.phase === 'running') {
    ride.elapsed += dt; ride.progress = Math.min(1, ride.elapsed / ride.definition.interactionDuration);
    if (ride.definition.key !== 'stage') ride.angle = smooth(ride.progress) * TAU;
    if (ride.progress === 1) ride.phase = 'unloading';
  } else if (ride.occupied === 0) {
    ride.phase = 'loading'; ride.elapsed = 0; ride.progress = 0;
    if (ride.definition.key !== 'stage') ride.angle = 0;
  }
}

export function canBoardRide(ride: ParkRideRuntime, slot: number) {
  if (!ride.operational || ride.slots[slot] >= 0) return false;
  if (ride.definition.key === 'swings' && slot >= chairPositions(ride.slots.length)) {
    for (let first = 0; first < chairPositions(ride.slots.length); first++) if (ride.slots[first] < 0) return false;
  }
  const mode = parkRideModes[ride.definition.key];
  return mode === 'independent' || mode === 'batch' && ride.phase === 'loading'
    || mode === 'indexed' && ride.stationary && ride.stationSlot === slot;
}

export function rideEntranceClear(ride: ParkRideRuntime, visitors: readonly ParkVisitor[]) {
  for (let i = 0; i < ride.slots.length; i++) {
    const id = ride.slots[i];
    if (id < 0) continue;
    const v = visitors[id];
    if (v.phase === 'boarding' && (v.boardingStage === 0 || ride.definition.key === 'slide')) return false;
    // Slide occupants share the staircase and chute; dispatch at safe headways.
    if (ride.definition.key === 'slide' && v.phase === 'riding' && v.elapsed < 1.25) return false;
  }
  return true;
}

export function completedRide(ride: ParkRideRuntime, visitor: ParkVisitor) {
  const mode = parkRideModes[ride.definition.key];
  return mode === 'independent' ? visitor.elapsed >= ride.definition.interactionDuration
    : mode === 'batch' ? ride.phase === 'unloading'
      : ride.stationary && ride.stationSlot === visitor.slot && ride.angle - visitor.rideStartAngle >= TAU - .001;
}
