import { ACCOUNT_PREFIX } from '../shared/constants';
import { uniqueId } from '../platform/UniqueId';
import { accountEpochKey } from './accountEpoch';

export const SAVE_KEY = ACCOUNT_PREFIX + ':player';
export const playerSaveKey = (name: string, root = SAVE_KEY) => root + ':' + name;
export const legacyGateSourceKey = (root = SAVE_KEY) => playerSaveKey('legacy-gate-source', root);

export function clearPlayerSave(storage: Storage, root: string) {
  // Other open pages and in-flight requests must stop writing the old player's progress.
  if (root === SAVE_KEY) storage.setItem(accountEpochKey, uniqueId());
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
  for (const key of keys) {
    if (key?.startsWith(root + ':')) storage.removeItem(key);
  }
  storage.removeItem(root);
}
