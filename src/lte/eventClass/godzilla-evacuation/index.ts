import { loadMonster } from './MonsterActor';
import { Encounter } from './Encounter';
import { monsterCuePreviews } from './MonsterPatches';
import type { EventClassContext } from '../EventClass';

export function createEvent(context: EventClassContext) {
  const playback = loadMonster(context);
  let actor: Awaited<typeof playback.ready> | undefined;
  const encounter = new Encounter(context, raycaster => actor?.hitTest(raycaster) ?? false);
  let error: unknown;
  let disposed = false;
  const ready = playback.ready.then(
    (ready) => {
      if (disposed) return;
      actor = ready;
      encounter.update(0, actor);
    },
    (cause) => {
      error = cause;
    },
  );
  return {
    ready,
    audioPreviews: monsterCuePreviews,
    onStart: () => encounter.start(),
    onResume: () => encounter.restore(),
    update(dt: number) {
      if (error) throw error;
      if (actor) encounter.update(dt, actor);
    },
    dispose() { disposed = true; playback.dispose(); },
  };
}
