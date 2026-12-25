import { ACCOUNT_PREFIX } from '../shared/constants';
import { accountEpochKey } from '../storage/accountEpoch';
import { legacyGateSourceKey, playerSaveKey, SAVE_KEY } from '../storage/playerSaveScope';
import { EventSaveStore } from '../lte/save/EventSaveStore';
import { awardClaimKey } from './AwardClaimJournal';
import type { Profile } from './PlayerBackup';

export const profileKey = playerSaveKey('profile');
export const publicEditKey = playerSaveKey('public-profile-edit');
export const pendingProfileKey = playerSaveKey('profile-pending-sync');
export const baseKey = (id: string) => playerSaveKey('backup-base:') + id;
const archivePrefix = ACCOUNT_PREFIX + ':local-player:';
const sharedKeys = [SAVE_KEY, profileKey, publicEditKey, pendingProfileKey, awardClaimKey,
  legacyGateSourceKey(), playerSaveKey('lte:calendar')];

export type LocalIdentity = 'credential' | 'missing' | 'unregistered';

export interface LocalPlayer {
  identity: LocalIdentity;
  playerId: string;
  saveId: string;
  profile: Profile;
  location: number;
  levelIndex: number;
  savedAt: string | null;
  revision: number;
}

interface LocalSave {
  head: LocalPlayer;
  records: Record<string, string | null>;
  events: ReturnType<EventSaveStore['list']>;
}

// A crash before the switch journal commits must not create additional copies of an unbound guest.
export function unregisteredLocalId(storage: Storage) { return 'device-' + (storage.getItem(accountEpochKey) ?? 'first'); }

export function archiveLocalPlayer(storage: Storage, playerId: string, identity: LocalIdentity) {
  const records = Object.fromEntries([...sharedKeys, baseKey(playerId)].map(key => [key, storage.getItem(key)]));
  const campaign = JSON.parse(records[SAVE_KEY] ?? 'null');
  const profile: Profile | null = JSON.parse(records[profileKey] ?? 'null');
  if (campaign?.version !== 3 || !campaign.run || !Number.isInteger(campaign.location) ||
    !Number.isInteger(campaign.levelIndex) || !profile?.name || !profile.avatar)
    throw Error('Check this backup again.');
  const head: LocalPlayer = { playerId, identity, saveId: crypto.randomUUID(), profile, location: campaign.location,
    levelIndex: campaign.levelIndex, savedAt: campaign.savedAt ? new Date(campaign.savedAt).toISOString() : null,
    revision: Number(records[baseKey(playerId)]) || 0 };
  const entry: LocalSave = { head, records, events: new EventSaveStore(storage).list(playerId) };
  const key = archivePrefix + playerId, previous = storage.getItem(key);
  storage.setItem(key, JSON.stringify(entry));
  return () => {
    if (previous === null) storage.removeItem(key);
    else storage.setItem(key, previous);
  };
}

export function localPlayers(storage: Storage, activeId: string | null): LocalPlayer[] {
  const result: LocalPlayer[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(archivePrefix) || key === archivePrefix + (activeId ?? unregisteredLocalId(storage))) continue;
    const entry: LocalSave = JSON.parse(storage.getItem(key)!);
    if (key === archivePrefix + entry.head.playerId) result.push(entry.head);
  }
  return result;
}

export function selectedLocalSave(storage: Storage, choice: Pick<LocalPlayer, 'playerId' | 'saveId'>) {
  const raw = storage.getItem(archivePrefix + choice.playerId);
  const save: LocalSave | null = raw ? JSON.parse(raw) : null;
  if (save?.head?.playerId !== choice.playerId || save.head.saveId !== choice.saveId)
    throw Error('Check this backup again.');
  return save;
}

export function applyLocalSave(storage: Storage, choice: Pick<LocalPlayer, 'playerId' | 'saveId'>) {
  const save = selectedLocalSave(storage, choice);
  new EventSaveStore(storage).replace(choice.playerId, save.events);
  for (const key of [...sharedKeys, baseKey(choice.playerId)]) {
    const value = save.records[key];
    if (value == null) storage.removeItem(key);
    else storage.setItem(key, value);
  }
}

export function forgetLocalSave(storage: Storage, playerId: string) {
  storage.removeItem(archivePrefix + playerId);
}
