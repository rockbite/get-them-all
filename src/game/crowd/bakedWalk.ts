import type { InstancedBufferAttribute } from 'three/webgpu';

const FRAMES = 64;
export const WALK_CYCLE = 2 * Math.PI;
export const FULL_STRIDE_SPEED = 1.3;
export function advanceWalkPhase(phase: number, speed: number, dt: number) {
  return (phase + Math.min(4, speed) * 4.8 * dt) % WALK_CYCLE;
}
// Unit-amplitude walk from the Round and Round ordinary crowd vertex shader.
// Bake the two periodic channels once. Speed scales both at playback.
const swing = new Float32Array(FRAMES + 1);
const lift = new Float32Array(FRAMES + 1);
for (let frame = 0; frame <= FRAMES; frame++) {
  const phase = frame * WALK_CYCLE / FRAMES;
  swing[frame] = Math.sin(phase);
  lift[frame] = .04 * Math.abs(Math.cos(phase));
}

export function sampleWalk(target: InstancedBufferAttribute, index: number, phase: number, speed: number) {
  const weight = Math.min(1, speed / FULL_STRIDE_SPEED);
  const cursor = phase * FRAMES / WALK_CYCLE;
  const frame = Math.floor(cursor);
  const t = cursor - frame;
  target.setXYZ(index,
    weight * (swing[frame] + t * (swing[frame + 1] - swing[frame])),
    weight * (lift[frame] + t * (lift[frame + 1] - lift[frame])),
    weight,
  );
}

/** The same up-and-down step as the walker shader, for things a walker wears. */
export function walkBob(phase: number, speed: number) {
  return Math.min(1, speed / FULL_STRIDE_SPEED) * .04 * Math.abs(Math.cos(phase));
}
