import type { EventClassContext } from '../EventClass';
import { createDinosaurArt } from './DinosaurArt';
import { DinosaurEncounter, type OnHit } from './DinosaurEncounter';
import { DinosaurImpact, impactSounds } from './DinosaurImpact';
import { RangerStations } from './RangerStations';
import { StampedeEffects, stampedeSounds } from './StampedeEffects';
import { lensThwap, ThrownPassenger } from './ThrownPassenger';

export function validateConfig(value: unknown): asserts value is { cageSeconds: number; screenThrows?: boolean } {
  // The offer promises five minutes in every language shipped with this version.
  if (!value || typeof value !== 'object' || !('cageSeconds' in value) || value.cageSeconds !== 300)
    throw Error('Dinosaur Breakout requires a five-minute cage');
  if ('screenThrows' in value && typeof value.screenThrows !== 'boolean')
    throw Error('screenThrows must be a boolean');
}

export function createEvent(ctx: EventClassContext) {
  const config = ctx.skin.behaviorConfig;
  validateConfig(config);
  const allowScreenThrows = config.screenThrows !== false;
  const art = createDinosaurArt(ctx);
  const impacts = new DinosaurImpact(ctx);
  const stampede = new StampedeEffects(ctx);
  const stations = new RangerStations(ctx);
  const rider = new ThrownPassenger(ctx, art.mouthPosition);
  let contact: Parameters<OnHit> | undefined;
  const queueRider: OnHit = (...args) => { contact = args; };
  const encounter = new DinosaurEncounter(ctx, (x, z, yaw, mode, seconds, transported) => {
    art.pose(x, z, yaw, mode, seconds, transported);
    if (mode === 'caged') {
      rider.clear();
      stampede.clear();
      impacts.mesh.visible = false;
      contact = undefined;
    }
  }, config.cageSeconds, (...args) => {
    const [kind, x, z, age] = args;
    impacts.show(kind, x, z, age);
    queueRider(...args);
  }, stampede, stations.streets);
  function showRider() {
    if (!contact) return;
    const [kind, x, z, age, yaw, pending, towardCamera, kickCatch] = contact;
    rider.show(kind, x, z, yaw, pending, towardCamera && allowScreenThrows, age, kickCatch);
    contact = undefined;
  }
  let ready = false;
  return {
    audioPreviews: { ...impactSounds, ...stampedeSounds, lensThwap },
    ready: Promise.all([art.ready, stations.ready, stampede.ready]).then(() => { ready = true; showRider(); }),
    onStart: () => encounter.resume(),
    onResume: () => encounter.resume(queueRider),
    update(dt: number) {
      if (!ready) return;
      stations.update();
      impacts.update(dt);
      stampede.update(dt);
      encounter.update(dt);
      // The rig now has the frame's final pose, including the moving jaw socket.
      if (contact) showRider();
      else rider.update(dt);
    },
    onEnd() { encounter.end(); rider.clear(); stampede.clear(); impacts.mesh.visible = false; },
    dispose() { rider.dispose(); stations.dispose(); impacts.dispose(); stampede.dispose(); art.dispose(); },
  };
}
