import type { ParkAttraction, ParkAttractionKey } from './ParkCatalog';
import type { ParkPose, ParkRideRuntime, ParkVisitor } from './ParkTypes';

const TAU = Math.PI * 2;
const smooth = (t: number) => t * t * (3 - 2 * t);
export const parkRideModes: Readonly<Record<ParkAttractionKey, 'independent' | 'batch' | 'indexed'>> = {
  trampoline: 'independent', slide: 'independent', teacups: 'batch', ferris: 'indexed',
  bumper: 'batch', swings: 'batch', stage: 'independent',
};

/** Shared poses keep mechanical models and instanced visitors attached to exactly the same seats. */
export function sampleParkRidePose(a: ParkAttraction, slot: number, progress: number, out: ParkPose, angle = progress * TAU) {
  const t = Math.max(0, Math.min(1, progress));
  out.x = a.position.x; out.y = .25; out.z = a.position.z; out.yaw = 0;
  out.animationTime = progress * a.interactionDuration; out.animation = 'idle';
  samplers[a.key](a, slot, t, angle, out);
}

type Sampler = (a: ParkAttraction, slot: number, t: number, angle: number, out: ParkPose) => void;
const samplers: Readonly<Record<ParkAttractionKey, Sampler>> = {
  trampoline: (_a, slot, t, _angle, p) => {
    p.x += (slot % 3 - 1) * 1.05; p.z += (Math.floor(slot / 3) - .5) * 1.2;
    const jump = Math.abs(Math.sin(t * Math.PI * 5));
    // The cushions top out at .61; boarding and the low point of every bounce stay above them.
    p.y = .62 + jump * (1 + (slot % 3) * .15); p.animation = 'jump'; p.yaw = Math.sin(t * TAU) * .4;
  },
  slide: (_a, _slot, t, _angle, p) => {
    if (t < .48) {
      const f = t / .48; p.x -= .65; p.z += 1.25 - f * 2.3; p.y = .35 + f * 1.53;
      p.yaw = Math.PI; p.animation = 'walk';
    } else if (t < .6) {
      const f = (t - .48) / .12;
      p.x += -.65 + f * 1.25; p.z -= 1.05;
      p.y = 1.88 - smooth(Math.max(0, (f - .75) / .25)) * .23;
      p.yaw = Math.PI / 2; p.animation = f > .75 ? 'slide' : 'walk';
    } else if (t < .9) {
      const f = (t - .6) / .3; p.x += .6; p.z += -1.05 + f * 2.4; p.y = 1.65 - f * 1.5;
      p.animation = 'slide';
    } else {
      const f = (t - .9) / .1; p.x += .6; p.z += 1.35 + f * .6;
      p.y = .15 + smooth(f) * .10 + Math.sin(f * Math.PI) * .35; p.animation = 'cheer';
    }
  },
  teacups: (_a, slot, t, _angle, p) => {
    const theta = Math.floor(slot / 2) * TAU / 3 + smooth(t) * TAU * 2;
    const offset = slot % 2 === 0 ? -.20 : .20;
    p.x += Math.sin(theta) * 1.12 + Math.cos(theta) * offset;
    p.z += Math.cos(theta) * 1.12 - Math.sin(theta) * offset;
    p.y = .48; p.yaw = theta + Math.PI; p.animation = 'sit';
  },
  ferris: (a, slot, _t, angle, p) => {
    const theta = angle + slot * TAU / a.capacity;
    p.x += Math.sin(theta) * 2.8; p.y = 3.8 - Math.cos(theta) * 2.8 - .05;
    p.z += .04; p.animation = 'sit';
  },
  bumper: (_a, slot, t, _angle, p) => {
    const theta = slot * TAU / 4 + smooth(t) * TAU;
    p.x += Math.sin(theta) * 1.5; p.z += Math.cos(theta) * 1.2;
    p.y = .36; p.yaw = theta + Math.PI / 2; p.animation = 'sit';
  },
  swings: (_a, slot, t, _angle, p) => {
    const swing = Math.sin(t * TAU * 3 + slot * Math.PI) * Math.sin(t * Math.PI) * .7;
    p.x += slot === 0 ? -.75 : .75; p.z += Math.sin(swing) * 1.5;
    p.y = .345 + (1 - Math.cos(swing)) * 1.5; p.animation = 'sit';
  },
  stage: (_a, slot, t, _angle, p) => {
    p.x += (slot % 4 - 1.5) * .72; p.z += (Math.floor(slot / 4) - .5) * .8;
    p.y = .34 + Math.max(0, Math.sin(t * TAU * 3 + slot)) * .2;
    p.animation = 'cheer'; p.yaw = Math.sin(t * TAU + slot) * .4;
  },
};

export function updateRideMechanics(ride: ParkRideRuntime, visitors: readonly ParkVisitor[], dt: number) {
  if (!ride.operational && !ride.occupied) return;
  const mode = parkRideModes[ride.definition.key];
  if (mode === 'indexed') {
    let pause = false;
    for (let s = 0; s < ride.slots.length; s++) {
      const id = ride.slots[s];
      if (id >= 0 && (visitors[id].phase === 'boarding' || visitors[id].phase === 'exiting')) pause = true;
    }
    if (!pause) ride.clock += dt;
    const segment = ride.definition.interactionDuration / ride.slots.length;
    const step = Math.floor(ride.clock / segment), time = ride.clock - step * segment;
    const hold = segment * .35;
    ride.stationary = time <= hold;
    ride.stationSlot = (ride.slots.length - step % ride.slots.length) % ride.slots.length;
    ride.angle = (step + smooth(Math.max(0, (time - hold) / (segment - hold)))) * TAU / ride.slots.length;
    ride.progress = (ride.angle / TAU) % 1;
    ride.phase = 'running';
    return;
  }
  ride.clock += dt;
  if (mode === 'independent') return;
  if (ride.phase === 'loading') {
    let boarding = false;
    for (let s = 0; s < ride.slots.length; s++) if (ride.slots[s] >= 0 && visitors[ride.slots[s]].phase === 'boarding') boarding = true;
    ride.elapsed += dt;
    if (ride.occupied > 0 && !boarding && (ride.occupied === ride.slots.length || ride.elapsed > 2.5)) {
      ride.phase = 'running'; ride.elapsed = 0;
    }
  } else if (ride.phase === 'running') {
    ride.elapsed += dt; ride.progress = Math.min(1, ride.elapsed / ride.definition.interactionDuration);
    ride.angle = smooth(ride.progress) * TAU * (ride.definition.key === 'teacups' ? 2 : 1);
    if (ride.progress === 1) ride.phase = 'unloading';
  } else if (ride.occupied === 0) {
    ride.phase = 'loading'; ride.elapsed = 0; ride.progress = 0; ride.angle = 0;
  }
}

export function canBoardRide(ride: ParkRideRuntime, slot: number) {
  if (!ride.operational || ride.slots[slot] >= 0) return false;
  const mode = parkRideModes[ride.definition.key];
  return mode === 'independent' || mode === 'batch' && ride.phase === 'loading'
    || mode === 'indexed' && ride.stationary && ride.stationSlot === slot;
}

export function rideEntranceClear(ride: ParkRideRuntime, visitors: readonly ParkVisitor[]) {
  for (let i = 0; i < ride.slots.length; i++) {
    const id = ride.slots[i];
    if (id < 0) continue;
    const v = visitors[id];
    if (v.phase === 'boarding' && v.boardingStage === 0) return false;
    // Slide occupants share the staircase and chute; dispatch at safe headways.
    if (ride.definition.key === 'slide' && v.phase === 'riding' && v.elapsed < 1.9) return false;
  }
  return true;
}

export function completedRide(ride: ParkRideRuntime, visitor: ParkVisitor) {
  const mode = parkRideModes[ride.definition.key];
  return mode === 'independent' ? visitor.elapsed >= ride.definition.interactionDuration
    : mode === 'batch' ? ride.phase === 'unloading'
      : ride.stationary && ride.stationSlot === visitor.slot && ride.angle - visitor.rideStartAngle >= TAU - .001;
}
