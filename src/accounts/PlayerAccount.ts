import { validProfileFlag } from '../shared/countries';
import { AwardClaimJournal } from './AwardClaimJournal';
import { validName, portraitIds, type PublicProfile } from '../lte/contract/publicProfile';
import { actionKey, freshRun, stageDeletion, type ActionRequest, type AccountAction } from './AccountActions';
import { AccountEpoch } from '../storage/accountEpoch';
import { LteError, type LteHttp } from '../lte/net/LteHttp';
import { methods, type Method, type AccountLogin, type SignInRequest } from '../platform/native/AccountLogin';
import { SAVE_KEY } from '../storage/PlayerSave';
import { readLegacyGate } from '../storage/LegacyGateMigration';
import { parseCredential } from '../lte/contract/players';
import type { EventSaveStore } from '../lte/save/EventSaveStore';
import {
  adoptPlayerCredential,
  baseKey,
  listLocalPlayers,
  stageGoogleRestore,
  stageLocalPlayer,
  localProfile,
  profileKey,
  pendingProfileKey,
  stageRestore,
  publicEditKey,
  type Profile,
  type Snapshot,
  type BackupHead,
  type CloudBackup,
} from './PlayerBackup';

type AccountInfo = BackupHead & {
  availableMethods?: Method[];
  linkedMethods?: Method[];
  firebaseUid?: string | null;
  profile?: PublicProfile;
};
type RecoveryProof = { key: string } | { method: Method; token: string; challengeId: string };
type IdentityScope = { check(): Promise<void>; cancel(): void };
type LocalPlayer = ReturnType<typeof listLocalPlayers>[number];
export type RecoveryPreview = Pick<BackupHead, 'playerId' | 'revision' | 'savedAt'> & { profile: Profile; location: number; levelIndex: number };
export type BackupChoice = {
  head: RecoveryPreview;
  localAlternative?: RecoveryPreview;
  fromDevice?: boolean;
  retainsPlayer?: boolean;
  restore(): Promise<void>;
  cancel?: () => void;
  restarted?: boolean;
  useDevice?: () => Promise<void>;
};
export class PlayerAccount {
  profile: PublicProfile;
  private profileUpload?: Promise<void>;
  private profileVersion = 0;
  head?: BackupHead;
  methods: Method[] = [];
  linkedMethods: Method[] = [];
  private firebaseUid?: string | null;
  private identityAttempt = 0;
  private refreshAttempt = 0;
  conflict?: CloudBackup;
  private resetElsewhere = false;
  private rewardsElsewhere = false;
  private readonly claims: AwardClaimJournal;
  private resuming?: Promise<void>;
  private epoch: AccountEpoch;
  private base: number;
  private readonly initialId;
  private auto?: ReturnType<typeof setTimeout>;
  private nextAutoAt = 0;
  private uploaded?: { signature: string; savedAt: unknown; at: number };
  private queuedSave?: { expected?: number; automatic: boolean };
  private reconnect?: AbortController;
  private saving?: Promise<void>;
  constructor(
    private storage: Storage,
    private events: EventSaveStore,
    private http: LteHttp | undefined,
    private flush: () => void,
    private restart: () => void,
    installation: string,
    private readonly login?: Pick<AccountLogin, 'available' | 'proof'>,
  ) {
    this.epoch = new AccountEpoch(storage);
    this.claims = new AwardClaimJournal(storage, request => this.api.account('POST', '/award-claims', request));
    this.profile = localProfile(storage, installation);
    if (http)
      http.onAccountDeleted = (id) => {
        if (this.epoch.current && stageDeletion(storage, id)) this.restart();
      };
    this.initialId = http?.currentPlayerId;
    this.base = Number(storage.getItem(baseKey(this.initialId ?? ''))) || 0;
  }
  get campaignRevision() { return this.base; }
  get onlineCapable() {
    return !!this.http;
  }
  get hasProviderLogin() { return !!this.http && !!this.login; }
  async discoverRecoveryMethods(): Promise<Method[]> {
    if (!this.http || !this.login) return [];
    const [local, server] = await Promise.all([this.login.available(), this.http.accountProviders()]);
    this.epoch.requireCurrent();
    return local.filter(method => server.availableMethods.includes(method));
  }
  get pendingProfile() {
    return this.storage.getItem(pendingProfileKey) !== null;
  }
  get playerId() {
    return this.http?.currentPlayerId;
  }
  edit(patch: Partial<Pick<Profile, 'name' | 'avatar' | 'country'>>) {
    this.epoch.requireCurrent();
    const profile = { ...this.profile, ...patch, introduced: true };
    if (patch.country !== undefined && !validProfileFlag(patch.country)) throw Error('Invalid country.');
    if (!validName(profile.name) || !portraitIds.includes(profile.avatar))
      throw Error('Choose a name with 1 to 20 letters or numbers.');
    const pending = JSON.parse(this.storage.getItem(publicEditKey) ?? '{}');
    this.storage.setItem(publicEditKey, JSON.stringify({ ...pending, ...patch, introduced: true, importOnly: false }));
    this.storage.setItem(pendingProfileKey, '1');
    this.rememberProfile(profile);
    void this.syncPublicProfile().catch(() => {});
  }
  private rememberProfile(profile: PublicProfile) {
    this.storage.setItem(profileKey, JSON.stringify(profile));
    this.profile = profile;
    this.profileVersion++;
  }
  receiveProfile(profile: PublicProfile) {
    if (this.epoch.current && !this.storage.getItem(publicEditKey)) this.rememberProfile(profile);
  }
  syncPublicProfile(): Promise<void> {
    if (!this.http || !this.storage.getItem(publicEditKey)) return Promise.resolve();
    return this.profileUpload ??= this.uploadProfile().finally(() => { this.profileUpload = undefined; });
  }
  private async uploadProfile() {
    let raw: string | null;
    while ((raw = this.storage.getItem(publicEditKey))) {
      this.epoch.requireCurrent();
      const profile = await this.api.account<PublicProfile>('PUT', '/profile', JSON.parse(raw));
      this.epoch.requireCurrent();
      if (this.storage.getItem(publicEditKey) !== raw) continue;
      this.rememberProfile(profile);
      this.storage.removeItem(publicEditKey);
    }
  }
  private get api() {
    if (!this.http) throw Error('Cloud backup is unavailable in this build.');
    return this.http;
  }
  async refresh() {
    const attempt = ++this.refreshAttempt;
    await this.syncPublicProfile();
    const version = this.profileVersion;
    const head = await this.api.account<AccountInfo>('GET', '');
    this.epoch.requireCurrent();
    if (
      head.playerId !== this.playerId || (this.initialId && head.playerId !== this.initialId) ||
      (this.head && this.head.playerId !== head.playerId)
    )
      throw Error('Your account changed. Restart the game.');
    if (!this.head || head.revision >= this.head.revision) this.head = head;
    if (head.profile && version === this.profileVersion) this.receiveProfile(head.profile);
    const local = head.availableMethods?.length && this.login ? await this.login.available() : [];
    this.epoch.requireCurrent();
    if (attempt !== this.refreshAttempt) return;
    this.methods = local.filter(method => head.availableMethods?.includes(method));
    this.linkedMethods = methods.filter(method => head.linkedMethods?.includes(method) || head.method === method);
    this.firebaseUid = head.firebaseUid;
  }
  save(expected?: number): Promise<void> {
    return this.queueSave(expected, false);
  }
  private queueSave(expected: number | undefined, automatic: boolean): Promise<void> {
    // Collapse calls during an upload into one fresh snapshot. An explicit conflict
    // decision takes precedence over an ordinary request queued behind it.
    this.queuedSave = {
      expected: expected ?? this.queuedSave?.expected,
      automatic: automatic && (this.queuedSave?.automatic ?? true),
    };
    if (this.saving) return this.saving;
    const drain = async () => {
      while (this.queuedSave) {
        const request = this.queuedSave;
        this.queuedSave = undefined;
        await this.write(request.expected ?? this.base, request.automatic, request.expected !== undefined);
      }
    };
    this.saving = drain().finally(() => {
      this.saving = undefined;
      this.queuedSave = undefined;
    });
    return this.saving;
  }
  private async write(expected: number, automatic: boolean, force: boolean) {
    if (this.storage.getItem(actionKey)) throw Error('Reconnect to finish the confirmed account change.');
    if (!this.head) await this.refresh();
    this.epoch.requireCurrent();
    const playerId = this.head!.playerId;
    try {
      const before = this.base;
      const recovered = await this.claims.recover(playerId);
      this.epoch.requireCurrent();
      if (recovered) {
        if (recovered.revision > this.base) {
          this.storage.setItem(baseKey(playerId), String(recovered.revision));
          this.base = recovered.revision;
          this.head = recovered;
        }
        this.claims.complete();
        if (expected === before) expected = this.base;
      }
    } catch (err) { await this.backupError(err); throw err; }
    this.flush();
    const raw = this.storage.getItem(SAVE_KEY);
    if (!raw) throw Error('Play a little longer before saving.');
    const cloudCampaign: Snapshot['campaign'] = JSON.parse(raw);
    // Undelivered telemetry stays in the device save until the local transport accepts it.
    if (cloudCampaign.analytics) cloudCampaign.analytics.pending = [];
    const snapshot: Snapshot = {
      version: 1,
      profile: this.profile,
      campaign: cloudCampaign,
      events: this.events.list(playerId).sort((a, b) => a.occurrenceId.localeCompare(b.occurrenceId)),
    };
    // Only the campaign's checkpoint timestamp is excluded from progress comparison.
    // Event paid-through times, receipts, timers, balances and all other fields remain dirty data.
    const { savedAt, ...campaign } = snapshot.campaign as Snapshot['campaign'] & { savedAt?: unknown };
    const signature = JSON.stringify({ ...snapshot, campaign });
    const previous = this.uploaded;
    const now = Date.now();
    if (!force && !this.conflict && this.head!.revision === this.base && previous?.signature === signature &&
      (previous.savedAt === savedAt || (automatic && now - previous.at < 300_000))) return;
    this.nextAutoAt = now + this.autoDelay();
    try {
      const body = { playerId, revision: expected, sourceRevision: this.base, snapshot };
      const head = await this.claims.write(body) ?? await this.api.account<BackupHead>('PUT', '/backup', body);
      this.epoch.requireCurrent();
      this.storage.setItem(baseKey(playerId), String(head.revision));
      this.head = head;
      this.base = head.revision;
      this.uploaded = { signature, savedAt, at: Date.now() };
      if (this.storage.getItem(profileKey) === JSON.stringify(snapshot.profile))
        this.storage.removeItem(pendingProfileKey);
      this.conflict = undefined;
      this.claims.complete();
    } catch (err) {
      await this.backupError(err);
      throw err;
    }
  }
  private autoDelay() { return 60_000 + Math.floor(Math.random() * 15_000); }
  startAuto(canSave: () => boolean) {
    if (!this.http) return;
    this.stop();
    this.nextAutoAt = Math.max(this.nextAutoAt, Date.now() + this.autoDelay());
    const sync = () => {
      if (this.storage.getItem(actionKey)) {
        if (!document.hidden && canSave()) void this.resumeAction().catch(() => {});
        return;
      }
      if (!document.hidden) void this.syncPublicProfile().catch(() => {});
      if (
        Date.now() >= this.nextAutoAt &&
        !this.saving &&
        !this.conflict &&
        !document.hidden &&
        canSave() &&
        (this.pendingProfile || this.base || this.head?.hasKey)
      ) {
        this.nextAutoAt = Date.now() + this.autoDelay();
        void this.queueSave(undefined, true).catch(() => {
          /* Keep the local edit queued for the next connection or manual save. */
        });
      }
    };
    const schedule = () => {
      this.auto = setTimeout(() => {
        sync();
        // Ineligible, hidden and unchanged clients must also wait before checking again.
        if (this.nextAutoAt <= Date.now()) this.nextAutoAt = Date.now() + this.autoDelay();
        schedule();
      }, Math.max(0, this.nextAutoAt - Date.now()));
    };
    schedule();
    this.reconnect = new AbortController();
    window.addEventListener('online', sync, { signal: this.reconnect.signal });
    if (this.pendingProfile || this.storage.getItem(publicEditKey) || this.storage.getItem(actionKey)) sync();
  }
  stop() {
    this.identityAttempt++;
    clearTimeout(this.auto);
    this.reconnect?.abort();
  }
  async generate() {
    await this.save();
    const { key } = await this.api.account<{ key: string }>('POST', '/key', {
      playerId: this.head!.playerId,
    });
    this.head!.hasKey = true;
    return key;
  }
  private async identityScope() {
    const attempt = ++this.identityAttempt;
    const guard = await this.api.captureAccountScope();
    const current = () => {
      this.epoch.requireCurrent();
      if (attempt !== this.identityAttempt || this.storage.getItem(actionKey))
        throw Error('The account changed. Reopen Profile.');
    };
    const check = async () => { current(); await guard(); current(); };
    await check();
    return { check, cancel: () => { if (attempt === this.identityAttempt) this.identityAttempt++; } };
  }
  private requireMethod(method: Method) {
    if (!this.login || !this.methods.includes(method)) throw Error('Account provider unavailable.');
    return this.login;
  }
  async link(method: Method) {
    const scope = await this.identityScope();
    await this.refresh();
    await scope.check();
    const login = this.requireMethod(method);
    if (this.linkedMethods.includes(method)) return;
    const playerId = this.head!.playerId;
    const uid = this.firebaseUid;
    if (!uid && this.linkedMethods.length) throw Error('Sign in again with a method already linked to this player.');
    const request: SignInRequest = uid ? { method, mode: 'add', expectedFirebaseUid: uid } : { method, mode: 'link' };
    await this.save();
    await scope.check();
    const token = await login.proof(request, scope.check);
    await scope.check();
    await this.refresh();
    await scope.check();
    this.requireMethod(method);
    if (this.firebaseUid !== uid || this.linkedMethods.includes(method)) throw Error('Reopen your profile to check your account.');
    const proof = { playerId, method, token };
    const { challengeId } = await this.api.account<{ challengeId: string }>('POST', '/link-challenge', proof);
    await scope.check();
    await this.api.account('POST', '/link', { ...proof, challengeId });
    await scope.check();
    await this.refresh();
  }
  async recover(key: string): Promise<BackupChoice> {
    const scope = await this.identityScope();
    const { head, confirm } = await this.preview({ key }, scope);
    return { head, cancel: scope.cancel, restore: async () => {
      await this.install(await confirm(), scope.check);
      scope.cancel();
    } };
  }
  get localPlayers() { return listLocalPlayers(this.storage); }
  async chooseLocalPlayer(selected: LocalPlayer): Promise<BackupChoice> {
    const scope = await this.identityScope();
    return { head: selected, fromDevice: true, retainsPlayer: true, cancel: scope.cancel,
      restore: () => this.switchPlayer(scope, () => stageLocalPlayer(this.storage, selected, scope.check)) };
  }
  async recoverWith(method: Method): Promise<BackupChoice | undefined> {
    const scope = await this.identityScope();
    if (!this.login || !(await this.discoverRecoveryMethods()).includes(method))
      throw Error('Account provider unavailable.');
    await scope.check();
    const token = await this.login.proof({ method, mode: 'login' }, scope.check);
    await scope.check();
    const proof = { method, token };
    const { challengeId } = await this.api.recoverChallenge(proof);
    await scope.check();
    const { head, confirm } = await this.preview({ ...proof, challengeId }, scope);
    if (head.playerId === this.playerId && hasLocalCampaign(this.storage)) {
      const credential = parseCredential(await confirm());
      await this.switchPlayer(scope, () => adoptPlayerCredential(this.storage, credential, scope.check));
      return;
    }
    const archived = this.localPlayers.find(player => player.playerId === head.playerId);
    return {
      head, cancel: scope.cancel, retainsPlayer: this.playerId !== head.playerId && hasLocalCampaign(this.storage),
      localAlternative: archived,
      useDevice: archived && (async () => {
        const credential = parseCredential(await confirm());
        await this.switchPlayer(scope, () => stageLocalPlayer(this.storage, archived, scope.check, credential));
      }),
      restore: async () => {
        const backup = await confirm();
        await this.switchPlayer(scope, () => stageGoogleRestore(this.storage, backup, scope.check));
      },
    };
  }
  private async switchPlayer(scope: IdentityScope, stage: () => Promise<void>) {
    await this.saving;
    await scope.check();
    this.flush();
    await stage();
    scope.cancel();
    await this.restart();
  }
  private async preview(proof: RecoveryProof, scope: IdentityScope) {
    const head = await this.api.recoverAccount<RecoveryPreview>(proof);
    await scope.check();
    return { head, confirm: async () => {
      await this.saving;
      await scope.check();
      const backup = await this.api.recoverAccount<CloudBackup>({ ...proof, confirmedRevision: head.revision });
      await scope.check();
      if (head.playerId !== backup.playerId || head.revision !== backup.revision)
        throw Error('Check this backup again.');
      return backup;
    } };
  }
  conflictChoice(): BackupChoice | undefined {
    const backup = this.conflict;
    if (!backup) return;
    return {
      head: { ...backup, profile: backup.publicProfile ?? backup.snapshot.profile, ...position(backup.snapshot) },
      restarted: this.resetElsewhere,
      useDevice: this.resetElsewhere || this.rewardsElsewhere || this.claims.pending ? undefined : () => this.save(backup.revision),
      restore: async () => {
        const latest = await this.api.account<CloudBackup>('GET', '/backup');
        if (latest.revision !== backup.revision) {
          this.conflict = latest;
          throw new LteError(409, 'save_conflict', 'A newer backup is available.');
        }
        await this.install(latest);
      },
    };
  }
  async changeAccount(kind: AccountAction) {
    this.epoch.requireCurrent();
    const raw = this.storage.getItem(actionKey);
    if (raw) {
      if ((JSON.parse(raw) as ActionRequest).kind !== kind)
        throw Error('Finish the pending account change first.');
      await this.resumeAction();
      return;
    }
    await this.saving;
    if (kind === 'start-over') await this.save();
    else {
      this.flush();
      if (!this.head) await this.refresh();
    }
    const request: ActionRequest = {
      kind,
      playerId: this.head!.playerId,
      revision: this.head!.revision,
      requestId: crypto.randomUUID(),
    };
    this.storage.setItem(actionKey, JSON.stringify(request));
    await this.resumeAction();
  }
  private resumeAction(): Promise<void> {
    if (!this.resuming)
      this.resuming = this.completeAction().finally(() => {
        this.resuming = undefined;
      });
    return this.resuming;
  }
  private async completeAction() {
    const request = JSON.parse(this.storage.getItem(actionKey) ?? 'null') as ActionRequest | null;
    if (!request) return;
    this.epoch.requireCurrent();
    if (request.playerId !== this.playerId) throw Error('The account changed. Reopen Profile.');
    try {
      if (request.kind === 'delete') {
        await this.api.account('POST', '/delete', { ...request, confirm: 'DELETE_ACCOUNT' });
        if (this.epoch.current && stageDeletion(this.storage, request.playerId)) this.restart();
      } else {
        await this.api.account('POST', '/start-over', { ...request, confirm: 'START_OVER', run: freshRun() });
        const restored = await this.api.account<CloudBackup>('GET', '/backup');
        await this.install(restored);
      }
    } catch (error) {
      if (error instanceof LteError && error.code === 'backup_changed') {
        this.storage.removeItem(actionKey);
        await this.refresh();
      }
      throw error;
    }
  }
  private async backupError(err: unknown) {
    if (err instanceof LteError && ['save_conflict', 'progress_reset', 'reward_conflict', 'claim_rejected'].includes(err.code)) {
      this.resetElsewhere = err.code === 'progress_reset';
      const backup = await this.api.account<CloudBackup>('GET', '/backup');
      this.epoch.requireCurrent();
      this.conflict = backup.snapshot ? backup : undefined;
      this.rewardsElsewhere = err.code === 'reward_conflict' || (backup.rewardRevision ?? 0) > this.base;
    }
  }
  private async install(backup: CloudBackup, checkScope?: () => Promise<void>) {
    this.epoch.requireCurrent();
    this.flush();
    await stageRestore(this.storage, backup, checkScope);
    await this.restart();
  }
}
function position(snapshot: Snapshot) {
  return { location: snapshot.campaign.location, levelIndex: snapshot.campaign.levelIndex };
}

function hasLocalCampaign(storage: Storage) {
  const raw = storage.getItem(SAVE_KEY);
  if (!raw) return false;
  try {
    const save = JSON.parse(raw);
    return (save?.version === 3 && save.run != null && typeof save.run === 'object' &&
      Number.isInteger(save.location) && Number.isInteger(save.levelIndex)) || !!readLegacyGate(save);
  } catch { return false; }
}
