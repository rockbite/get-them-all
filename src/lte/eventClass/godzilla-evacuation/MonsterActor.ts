import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MonsterPerformance } from './MonsterPerformance';
import type { EventClassScene } from '../EventClass';

interface MonsterContext {
  scene: Pick<EventClassScene, 'root' | 'camera' | 'output'>;
  asset(key: string): Uint8Array;
}

/** The event host owns placement and triggers. This factory owns the actor and its playback. */
export function loadMonster({ scene, asset }: MonsterContext) {
  let actor: MonsterPerformance | undefined;
  let disposed = false;
  const bytes = asset('monster');
  const ready = new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '').then((file) => {
    const monster = new MonsterPerformance(file, scene.output);
    if (disposed) {
      monster.dispose();
      throw Error('Monster was unloaded during preparation.');
    }
    actor = monster;
    scene.root.add(monster.root);
    return monster;
  });
  return {
    ready,
    dispose() {
      disposed = true;
      actor?.root.removeFromParent();
      actor?.dispose();
      actor = undefined;
    },
  };
}
