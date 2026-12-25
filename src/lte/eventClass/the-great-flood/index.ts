import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Mesh } from 'three/webgpu';
import type { EventClassContext } from '../EventClass';

interface TideConfig {
  riseAt: number;
  pumpAt: number;
  peakAt: number;
  drainSeconds: number;
  riskPerSecond: number;
  gemPrice: string;
  landingFreeboard?: number;
}

export function validateConfig(value: unknown): asserts value is TideConfig {
  if (!value || typeof value !== 'object') throw Error('Missing Flood tide settings');
  const config = value as TideConfig;
  const { riseAt, pumpAt, peakAt, drainSeconds, riskPerSecond, gemPrice } = config;
  if (![riseAt, pumpAt, peakAt, drainSeconds, riskPerSecond].every(Number.isFinite)
      || !(0 < riseAt && riseAt < pumpAt && pumpAt < peakAt && drainSeconds > 0)
      || !(0 < riskPerSecond && riskPerSecond < 1)
      || (config.landingFreeboard !== undefined && !(Number.isFinite(config.landingFreeboard) && config.landingFreeboard >= 0 && config.landingFreeboard <= 1))
      || typeof gemPrice !== 'string' || !/^[1-9]\d*$/.test(gemPrice))
    throw Error('Invalid Flood tide settings');
}

export function createEvent({ skin, gameplay, asset }: EventClassContext) {
  const config = skin.behaviorConfig;
  validateConfig(config);
  if (!gameplay.harbor) throw Error('Flood requires a harbor layout');
  const { state, harbor } = gameplay;
  const { riseAt, pumpAt, peakAt, drainSeconds, gemPrice, riskPerSecond, landingFreeboard } = config;
  let offeredRound = 0;
  let disposed = false;
  const ready = new GLTFLoader().parseAsync(new Uint8Array(asset('quay')).buffer,'').then(file=>{
    const mesh=file.scene.getObjectByName('Quay') as Mesh;
    if (!mesh?.geometry) throw Error('Flood package is missing its quay mesh');
    const original = mesh.geometry;
    const surface = original.index ? original.toNonIndexed() : original;
    if (surface !== original) original.dispose();
    for (const material of [mesh.material].flat()) material.dispose();
    if (disposed) surface.dispose();
    else harbor.setSurface(surface);
  });

  function waterLevel() {
    return Math.min(1, Math.max(0, (state.elapsed - riseAt) / (peakAt - riseAt)));
  }

  function update(dt: number) {
    if (gameplay.takeAction()) {
      state.drainFrom = waterLevel();
      state.drainLeft = drainSeconds;
      state.elapsed = 0;
      state.lossClock = 0;
      state.round++;
      gameplay.offer();
    }
    if (state.drainLeft > 0) {
      const drained = Math.min(dt, state.drainLeft);
      dt -= drained;
      state.drainLeft -= drained;
      harbor.setTide(state.drainFrom * state.drainLeft / drainSeconds, landingFreeboard);
      if (state.drainLeft > 0) return;
    }

    const previous = state.elapsed;
    state.elapsed = Math.min(peakAt, state.elapsed + dt);
    const level = waterLevel();
    harbor.setTide(level, landingFreeboard);
    if (state.elapsed >= pumpAt && offeredRound !== state.round) {
      gameplay.offer({
        title: 'Pump out the water',
        description: 'Drain the quay and stop swimmers from drowning.',
        instance: state.round,
        gemPrice,
        useActionArt: true,
        icon: [],
      });
      offeredRound = state.round;
    }

    if (level === 0) return;
    state.lossClock += Math.max(0, dt - Math.max(0, riseAt - previous));
    while (state.lossClock >= 1) {
      state.lossClock--;
      // Uniform samples of the live crowd make risk scale with the flooded share.
      const expected = Math.min(4, harbor.passengerCount * riskPerSecond * level);
      const whole = Math.floor(expected);
      const rolls = whole + Number(Math.random() < expected - whole);
      for (let i = 0; i < rolls; i++) harbor.tryDrown();
    }
  }

  function resume() {
    state.round ??= 1;
    state.elapsed ??= 0;
    state.lossClock ??= 0;
    state.drainLeft ??= 0;
    state.drainFrom ??= 0;
    update(0);
  }

  return {
    ready,
    onStart: resume,
    onResume: resume,
    update,
    onEnd() { gameplay.offer(); harbor.setTide(0); },
    dispose() { disposed=true; harbor.setTide(0); },
  };
}
