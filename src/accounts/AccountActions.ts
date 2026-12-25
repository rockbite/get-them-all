import { ACCOUNT_PREFIX } from '../shared/constants';
import { pendingAnalyticsKey } from '../storage/restoredAnalytics';
import { awardClaimKey } from './AwardClaimJournal';
import { legacyGateSourceKey, playerSaveKey } from '../storage/playerSaveScope';
import { levelForCity } from '../game/economy/Balance';
import { LevelRun } from '../game/economy/LevelRun';
import { accountEpochKey } from '../storage/accountEpoch';
import { SAVE_KEY } from '../storage/PlayerSave';
import { EventSaveStore } from '../lte/save/EventSaveStore';
import { accountAdProtectionKey } from '../platform/billing/AccountAdProtection';
import { credentialKey, deletionKey, restoreKey } from '../lte/net/SessionVault';

export const legacyTicketJournalPrefix = (owner: string) => ACCOUNT_PREFIX + ':legacy-ticket-spend:' + owner + ':';

export type AccountAction = 'start-over' | 'delete';
export type ActionRequest = { kind: AccountAction; playerId: string; revision: number; requestId: string };
export const actionKey = ACCOUNT_PREFIX + ':pending-account-action';
export function freshRun() {
  return new LevelRun(levelForCity(0, 1)).snapshot();
}

export function stageDeletion(storage: Storage, playerId: string) {
  const current = JSON.parse(storage.getItem(credentialKey) ?? 'null');
  if (current?.playerId !== playerId) return false;
  const saved = JSON.parse(storage.getItem(SAVE_KEY) ?? 'null');
  // Spent purchases cannot be granted again to the next guest on this installation.
  storage.setItem(
    deletionKey,
    JSON.stringify({ playerId, epoch: crypto.randomUUID(), receipts: saved?.gemPurchaseReceipts ?? [] }),
  );
  return true;
}
export function finishDeletion(storage: Storage) {
  const raw = storage.getItem(deletionKey);
  if (!raw) return false;
  const { playerId, epoch, receipts } = JSON.parse(raw);
  storage.setItem(accountEpochKey, epoch);
  storage.removeItem(ACCOUNT_PREFIX + ':restriction:' + playerId);
  new EventSaveStore(storage).replace(playerId, []);
  if (receipts.length)
    storage.setItem(
      SAVE_KEY,
      JSON.stringify({ version: 3, wheelCatalog: 1, run: freshRun(), gemPurchaseReceipts: receipts }),
    );
  else storage.removeItem(SAVE_KEY);
  for (const key of [
    credentialKey,
    pendingAnalyticsKey(playerId),
    accountAdProtectionKey(playerId),
    legacyGateSourceKey(),
    playerSaveKey('backup-base:') + playerId,
    playerSaveKey('profile'),
    playerSaveKey('profile-pending-sync'),
    playerSaveKey('public-profile-edit'),
    playerSaveKey('lte:calendar'),
    restoreKey,
    actionKey,
    awardClaimKey,
  ])
    storage.removeItem(key);
  // The service finalizes this deleted identity's outstanding reservations.
  const prefix = legacyTicketJournalPrefix(playerId);
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) storage.removeItem(key);
  }
  storage.removeItem(deletionKey);
  return true;
}
