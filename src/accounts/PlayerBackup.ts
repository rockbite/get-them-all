import { isStorageQuotaError, outgoingCampaignAnalytics, withRestoreSpace } from '../storage/restoredAnalytics';
import type { GameAnalyticsState } from '../analytics/GameAnalyticsState';
import { awardClaimKey } from './AwardClaimJournal';
import { legacyGateSourceKey, playerSaveKey } from '../storage/playerSaveScope';
import { applyLocalSave, archiveLocalPlayer, baseKey, forgetLocalSave, localPlayers, pendingProfileKey, profileKey,
  publicEditKey, selectedLocalSave, unregisteredLocalId, type LocalIdentity, type LocalPlayer } from './LocalPlayerSaves';
export { baseKey, pendingProfileKey, profileKey, publicEditKey, type LocalPlayer } from './LocalPlayerSaves';
import { finishDeletion, actionKey } from './AccountActions';
import { AccountEpoch, accountEpochKey } from '../storage/accountEpoch';
import { SAVE_KEY } from '../storage/PlayerSave';
import { EventSaveStore } from '../lte/save/EventSaveStore';
import { readEventSave, type EventSave, type SettledEventSave } from '../lte/save/EventSave';
import { deletionKey, restoreKey, SessionVault, withSessionLock } from '../lte/net/SessionVault';
import { parseCredential, type Credential } from '../lte/contract/players';
import { defaultProfile, portraitIds, validName, type PublicProfile } from '../lte/contract/publicProfile';
export { selectableAvatars as avatars } from '../lte/contract/publicProfile';
export type Profile = Omit<PublicProfile, 'introduced'> & { introduced?: boolean };
function validProfile(profile?: Profile): profile is Profile {
  return !!profile && validName(profile.name) && portraitIds.includes(profile.avatar);
}
export function localProfile(storage: Storage, installation: string): PublicProfile {
  let result = defaultProfile(installation);
  try {
    const p = JSON.parse(storage.getItem(profileKey) ?? 'null');
    if (validProfile(p)) {
      if (typeof p.introduced === 'boolean') return { ...p, introduced: p.introduced };
      // The old client only persisted this key on an edit or a restore.
      result = { ...p, introduced: true };
      storage.setItem(publicEditKey, JSON.stringify({ ...result, importOnly: !storage.getItem(pendingProfileKey) }));
    }
  } catch { /* Invalid legacy profile. */ }
  storage.setItem(profileKey, JSON.stringify(result));
  return result;
}
export interface Snapshot {
  version: 1;
  profile: Profile;
  campaign: { version: 3; location: number; levelIndex: number; run: object; analytics?: GameAnalyticsState };
  events: (EventSave | SettledEventSave)[];
}
export interface BackupHead {
  playerId: string;
  revision: number;
  savedAt: string | null;
  hasKey: boolean;
  method: string | null;
}
export type CloudBackup = BackupHead & { snapshot: Snapshot; publicProfile?: PublicProfile; secret?: string; rewardRevision?: number };
function validate(backup: CloudBackup) {
  const { snapshot: s } = backup;
  if (
    !Number.isSafeInteger(backup.revision) ||
    backup.revision < 1 ||
    s?.version !== 1 ||
    !validProfile(s.profile) ||
    s.campaign?.version !== 3 ||
    !s.campaign.run ||
    !Number.isInteger(s.campaign.levelIndex) ||
    !Number.isInteger(s.campaign.location) ||
    !Array.isArray(s.events)
  )
    throw Error('This backup needs a newer game version.');
  for (const event of s.events) readEventSave(event, backup.playerId, event.occurrenceId);
}
type SelectedPlayer = Pick<LocalPlayer, 'playerId' | 'saveId'>;
type RestoreTarget =
  | { kind?: 'cloud'; backup: CloudBackup }
  | { kind: 'session'; playerId: string }
  | { kind: 'local'; selected: SelectedPlayer; withoutBearer?: 'missing' | 'unregistered' };
type CheckScope = () => Promise<void>;
type RestoreRequest = RestoreTarget & { epoch?: string; credential?: Credential };
type Prepare = () => Promise<{ credential: Credential | null; target: RestoreTarget }>;

function stageChange(storage: Storage, vault: SessionVault, prepare: Prepare, checkScope?: CheckScope,
  preserveOutgoing = false) {
  const origin = new AccountEpoch(storage);
  return withSessionLock(async () => {
    if (storage.getItem(deletionKey) || storage.getItem(restoreKey))
      throw Error('Your account has changed. Reopen the game.');
    await checkScope?.();
    origin.requireCurrent();
    const { credential, target } = await prepare();
    let outgoing: { playerId: string; identity: LocalIdentity } | undefined;
    const targetId = target.kind === 'local' ? target.selected.playerId : credential!.playerId;
    if (preserveOutgoing && storage.getItem(SAVE_KEY) && vault.playerId !== targetId) {
      const bound = vault.playerId;
      if (bound && await vault.lostBearerFor(bound)) outgoing = { playerId: bound, identity: 'missing' };
      else {
        const saved = await vault.read();
        if (saved) {
          await vault.retain(saved);
          outgoing = { playerId: saved.playerId, identity: 'credential' };
        } else {
          if (bound) throw Error('Invalid player credential.');
          outgoing = { playerId: unregisteredLocalId(storage), identity: 'unregistered' };
        }
      }
    }
    const epoch = crypto.randomUUID();
    if (credential) await vault.stage(credential, epoch);
    let undoArchive: (() => void) | undefined;
    try {
      await checkScope?.();
      origin.requireCurrent();
      if (storage.getItem(deletionKey)) throw Error('Your account has changed. Reopen the game.');
      if (outgoing) undoArchive = archiveLocalPlayer(storage, outgoing.playerId, outgoing.identity);
      const request: RestoreRequest = { ...target, epoch, credential: vault.protected ? undefined : credential ?? undefined };
      const stage = (value: RestoreRequest) => storage.setItem(restoreKey, JSON.stringify(value));
      try { stage(request); }
      catch (error) {
        if (request.kind !== 'cloud' || !isStorageQuotaError(error)) throw error;
        await withRestoreSpace(storage, request.backup, outgoingCampaignAnalytics(storage, targetId),
          backup => stage({ ...request, backup }));
      }
    } catch (error) {
      undoArchive?.();
      await vault.clearStage();
      throw error;
    }
  });
}

function cloudTarget(vault: SessionVault, backup: CloudBackup): Prepare {
  validate(backup);
  return async () => {
    const { secret, ...publicBackup } = backup;
    const credential = secret ? parseCredential(backup) : await vault.read();
    if (credential?.playerId !== backup.playerId) throw Error('Your account changed. Reopen Profile.');
    return { credential, target: { kind: 'cloud', backup: publicBackup } };
  };
}

export function stageRestore(storage: Storage, backup: CloudBackup, checkScope?: CheckScope, vault = new SessionVault(storage)) {
  return stageChange(storage, vault, cloudTarget(vault, backup), checkScope);
}

export function stageGoogleRestore(storage: Storage, backup: CloudBackup, checkScope: CheckScope, vault = new SessionVault(storage)) {
  return stageChange(storage, vault, cloudTarget(vault, backup), checkScope, true);
}

export function adoptPlayerCredential(storage: Storage, value: Credential, checkScope: CheckScope, vault = new SessionVault(storage)) {
  return stageChange(storage, vault, async () => {
    const credential = parseCredential(value);
    if (credential.playerId !== vault.playerId) throw Error('Your account changed. Reopen Profile.');
    return { credential, target: { kind: 'session', playerId: credential.playerId } };
  }, checkScope);
}

export function listLocalPlayers(storage: Storage) {
  return localPlayers(storage, new SessionVault(storage).playerId);
}

export function stageLocalPlayer(storage: Storage, selected: SelectedPlayer, checkScope: CheckScope,
  verifiedCredential?: Credential, vault = new SessionVault(storage)) {
  return stageChange(storage, vault, async () => {
    const saved = selectedLocalSave(storage, selected);
    if (!verifiedCredential && saved.head.identity !== 'credential')
      return { credential: null, target: { kind: 'local', selected, withoutBearer: saved.head.identity } };
    const credential = verifiedCredential ? parseCredential(verifiedCredential) : await vault.retained(selected.playerId);
    if (credential.playerId !== selected.playerId) throw Error('Your account changed. Reopen Profile.');
    return { credential, target: { kind: 'local', selected } };
  }, checkScope, true);
}

function applyCloudSave(storage: Storage, backup: CloudBackup) {
  const s = backup.snapshot;
  storage.setItem(SAVE_KEY, JSON.stringify(s.campaign));
  new EventSaveStore(storage).replace(backup.playerId, s.events);
  storage.setItem(profileKey, JSON.stringify(backup.publicProfile ?? s.profile));
  storage.setItem(baseKey(backup.playerId), String(backup.revision));
  storage.removeItem(playerSaveKey('lte:calendar'));
  storage.removeItem(actionKey);
  storage.removeItem(awardClaimKey);
  storage.removeItem(pendingProfileKey);
  storage.removeItem(publicEditKey);
}

// Applied before any save owner or network client starts. An interrupted installation replays on boot.
export async function finishRestore(storage: Storage, vault = new SessionVault(storage)) {
  if (!storage.getItem(deletionKey) && !storage.getItem(restoreKey)) return;
  await withSessionLock(async () => {
    const deletion = storage.getItem(deletionKey);
    if (deletion) {
      const { playerId } = JSON.parse(deletion);
      await vault.clearDeleted();
      await vault.forgetRetained(playerId);
      forgetLocalSave(storage, playerId);
      finishDeletion(storage);
      return;
    }
    const raw = storage.getItem(restoreKey);
    if (!raw) return;
    const request: RestoreRequest = JSON.parse(raw);
    const epoch = request.epoch ?? crypto.randomUUID();
    const withoutBearer = request.kind === 'local' ? request.withoutBearer : undefined;
    const credential = withoutBearer ? null :
      request.credential ? parseCredential(request.credential) : await vault.readStaged(epoch);
    const targetId = request.kind === 'local' ? request.selected.playerId
      : request.kind === 'session' ? request.playerId : request.backup.playerId;
    if (credential && credential.playerId !== targetId) throw Error('Invalid restore account.');
    if (request.kind === 'session' && vault.playerId !== targetId) throw Error('Invalid restore account.');
    const finishSession = async () => {
      if (credential) await vault.install(credential, epoch);
      else await vault.resumeWithoutBearer(withoutBearer === 'missing' ? targetId : null);
      await vault.clearStage();
      if (withoutBearer !== 'unregistered') await vault.forgetRetained(targetId);
      storage.removeItem(restoreKey);
      forgetLocalSave(storage, targetId);
    };
    if (request.kind === 'session' || request.kind === 'local') {
      storage.setItem(accountEpochKey, epoch);
      if (request.kind === 'local') applyLocalSave(storage, request.selected);
      await finishSession();
      return;
    }

    validate(request.backup);
    const outgoing = storage.getItem(accountEpochKey) === epoch ? undefined : outgoingCampaignAnalytics(storage, targetId);
    const journal = (backup: CloudBackup) => storage.setItem(restoreKey, JSON.stringify({ ...request, backup, epoch }));
    const install = async (backup: CloudBackup) => {
      storage.setItem(accountEpochKey, epoch);
      if (vault.playerId !== targetId) storage.removeItem(legacyGateSourceKey());
      applyCloudSave(storage, backup);
      await finishSession();
    };
    try {
      if (outgoing) storage.setItem(outgoing.key, outgoing.value);
      if (!request.epoch) journal(request.backup);
      await install(request.backup);
    } catch (error) {
      if (!isStorageQuotaError(error)) throw error;
      await withRestoreSpace(storage, request.backup, outgoing, async compact => {
        journal(compact);
        await install(compact);
      });
    }
  });
}
