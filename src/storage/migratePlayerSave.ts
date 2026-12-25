import { stagingBuild } from '../shared/constants';
import { PlayerSave } from './PlayerSave';
import { playerSaveKey } from './playerSaveScope';

/** Move older installations into the player namespace before cloud restores or game sessions open. */
export function migratePlayerSave(storage: Storage) {
  if (stagingBuild) return;
  const oldUnlock = 'get-them-out:dev:lte-unlocked';
  const unlock = storage.getItem(oldUnlock);
  if (unlock !== null) {
    if (unlock === '1') {
      const save = new PlayerSave(storage);
      const data = save.load();
      data.debugEventsUnlocked = true;
      save.write(data);
    }
    storage.removeItem(oldUnlock);
  }

  const move = (name: string) => {
    const old = 'get-them-out:' + name, key = playerSaveKey(name);
    const value = storage.getItem(old);
    if (value === null) return;
    if (storage.getItem(key) === null) storage.setItem(key, value);
    storage.removeItem(old);
  };
  for (const name of ['profile', 'profile-pending-sync', 'lte:calendar']) move(name);
  // Snapshot the dynamic names before changing storage order.
  const oldKeys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
  for (const key of oldKeys) {
    if (key?.startsWith('get-them-out:lte:save:') || key?.startsWith('get-them-out:backup-base:'))
      move(key.slice('get-them-out:'.length));
  }
}
