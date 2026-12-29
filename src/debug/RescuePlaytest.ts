import { rescueLayout, rescueLayouts, rescueMaximumReward } from '../game/minigame/RescueLayout';
import { STORAGE_PREFIX } from '../shared/constants';
import { RescueSave } from '../storage/RescueSave';

/** A review session never owns the persistent player's progress or device preferences. */
class PlaytestStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

/** Imported only by dev/debug boot. The URL selects a real board, with normal rules and temporary rewards. */
export function createRescuePlaytest(search: string, preferences: Pick<Storage, 'getItem'>) {
  const requested = new URLSearchParams(search).getAll('puzzle');
  if (!requested.length) return undefined;
  if (requested.length !== 1 || !/^[1-9]\d*$/.test(requested[0]))
    throw Error('Use one puzzle parameter with a playable puzzle ID.');
  const id = Number(requested[0]);
  rescueLayout(id);
  const storage = new PlaytestStorage();
  for (const name of ['language', 'music', 'sound', 'graphics', 'frame-limit', 'vibration', 'confirm-gems']) {
    const key = STORAGE_PREFIX + ':' + name, value = preferences.getItem(key);
    if (value !== null) storage.setItem(key, value);
  }
  const progress = new RescueSave(storage);
  progress.recordBuildIntro();
  while (progress.needsRescueIntro) progress.recordRescueIntro();
  for (const level of rescueLayouts) {
    if (level.id === id) break;
    progress.settle(level.id, rescueMaximumReward(level), true);
  }
  return { id, storage };
}
