import type { EventClassContext } from '../EventClass';
import { Airlift } from './Airlift';
import { createEncounter, sounds } from './Encounter';
import { Monster } from './Monster';
import { Plain } from './Plain';
import { Stations } from './Stations';
import { Trap } from './Trap';
import { ease, windowed } from './Timing';

export { validateConfig } from './Encounter';

export function createEvent(ctx: EventClassContext) {
  const { gameplay, scene } = ctx;
  const { monster, stations, plain, airlift, trap } = scene.buildParts(() => {
    const plain = new Plain(ctx);
    const stations = new Stations(scene, (slot) => ctx.read.stations[slot].state === 'locked');
    const monster = new Monster(scene);
    const { x, z } = monster.root.position;
    return { monster, stations, plain, airlift: new Airlift(scene, x, z), trap: new Trap(ctx) };
  });
  const encounter = createEncounter(ctx, trap, (ray) => trap.hit(ray) || monster.hit(ray));
  let framed = false;

  function draw() {
    const s = gameplay.state;
    const t = s.rescue;
    monster.pose(s);
    trap.update(monster.crater, monster.root.position);
    const shot = windowed(t, 0, 1.22, 6.65, 8.2);
    if (shot || framed) {
      // Frame the entire rescue, even when several groups were hit on
      // different parts of the approach. Keep the framing as they run out.
      const { min, max } = trap.bounds;
      const minX = Math.min(monster.root.position.x, min.x);
      const maxX = Math.max(monster.root.position.x, max.x);
      const minZ = Math.min(monster.root.position.z, min.z);
      const maxZ = Math.max(monster.root.position.z, max.z);
      const pan = ease((t - 2.61) / 1.13);
      const x = monster.root.position.x + ((minX + maxX) / 2 - monster.root.position.x) * pan;
      const z = monster.root.position.z + ((minZ + maxZ) / 2 - monster.root.position.z) * pan;
      const aspect = scene.camera.projectionMatrix.elements[5] / scene.camera.projectionMatrix.elements[0];
      const settle = ease((t - 3.6) / 1.95);
      const span = Math.max(16.5, (8.63 + pan * Math.max(0, Math.hypot(maxX - minX, maxZ - minZ) - 3.6)) / aspect);
      scene.frame(x, z, shot, span, 0.62 + settle * 0.3, -0.26, 3.46 - 2.42 * settle);
      framed = shot > 0;
    }
    plain.update(s.time);
    stations.update(s.time);
    airlift.setOrigin(monster.root.position.x, monster.root.position.z);
    airlift.update(t, monster.crater);
  }

  function start() {
    encounter.resume();
    draw();
  }
  let disposed = false;
  const ready = Promise.all([monster.attach(ctx.asset('monster')), plain.ready]).then(() => {
    if (!disposed) draw();
  });
  return {
    ready,
    audioPreviews: sounds,
    onStart: start,
    onResume: start,
    update(dt: number) {
      encounter.update(dt);
      draw();
    },
    onEnd() {
      gameplay.passengers.onArrival(null);
      gameplay.offer();
    },
    dispose() {
      disposed = true;
      monster.dispose();
      gameplay.passengers.onArrival(null);
      airlift.dispose();
      stations.dispose();
      plain.dispose();
    },
  };
}
