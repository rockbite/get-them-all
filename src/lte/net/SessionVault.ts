import { ACCOUNT_PREFIX } from '../../shared/constants';
import { nativePlatform } from '../../platform/native/NativePlatform';
import { nativeSecureStore } from '../../platform/native/NativeSecureStore';
import { parseCredential, type Credential } from '../contract/players';

export type LteStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const credentialKey = ACCOUNT_PREFIX + ':lte:player';
export const restoreKey = ACCOUNT_PREFIX + ':pending-account-restore';
export const deletionKey = ACCOUNT_PREFIX + ':committed-deletion';

const activeKey = ACCOUNT_PREFIX + '.session.v1';
const stagedKey = ACCOUNT_PREFIX + '.session.restore.v1';
const registrationMarker = JSON.stringify({ registering: true });

export class SessionVaultError extends Error {
  constructor(readonly code: 'credential_unavailable' | 'storage_unavailable') {
    super(code === 'credential_unavailable' ? 'Invalid player credential.' : 'Try again.');
  }
}

function storageFailed(): never { throw new SessionVaultError('storage_unavailable'); }

function parseRecord(raw: string) {
  try { return JSON.parse(raw); }
  catch { throw new SessionVaultError('credential_unavailable'); }
}

function readCredential(record: unknown): Credential {
  try { return parseCredential(record); }
  catch { throw new SessionVaultError('credential_unavailable'); }
}

let pending: Promise<unknown> = Promise.resolve();
export async function withSessionLock<T>(work: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) return navigator.locks.request(activeKey, work);
  const result = pending.then(work);
  pending = result.catch(() => {});
  return result;
}

export class SessionVault {
  constructor(private storage: LteStorage,
    private secure = nativePlatform.platform === 'android' && storage !== globalThis.sessionStorage
      ? nativeSecureStore : undefined) {}

  get protected() { return !!this.secure; }
  get playerId(): string | null {
    const raw = this.storage.getItem(credentialKey);
    if (!raw) return null;
    try {
      const id = JSON.parse(raw)?.playerId;
      return typeof id === 'string' ? id : null;
    } catch {
      return null;
    }
  }

  async lostBearerFor(playerId: string) {
    const raw = this.storage.getItem(credentialKey);
    if (!raw) return false;
    const marker = parseRecord(raw);
    return marker?.playerId === playerId && marker.secret === undefined &&
      (!this.secure || (await this.secure.get({ key: activeKey }).catch(storageFailed)).value == null);
  }

  // Capture even a missing bearer: an explicit recovery may repair this installation.
  async scope() {
    const active = this.secure ? (await this.secure.get({ key: activeKey }).catch(storageFailed)).value : null;
    return JSON.stringify([this.storage.getItem(credentialKey), active ?? null]);
  }

  async read(): Promise<Credential | null> {
    const localRaw = this.storage.getItem(credentialKey);
    if (!this.secure) {
      try { return localRaw === null ? null : parseCredential(JSON.parse(localRaw)); }
      catch { return null; } // Preserve the existing browser guest bootstrap.
    }

    const protectedRaw = (await this.secure.get({ key: activeKey }).catch(storageFailed)).value;
    const active = protectedRaw == null || protectedRaw === registrationMarker
      ? null : readCredential(parseRecord(protectedRaw));
    const local = localRaw === null ? null : parseRecord(localRaw);
    if (localRaw !== null) {
      if (local?.secret !== undefined) {
        const legacy = readCredential(local);
        if (active && (active.playerId !== legacy.playerId || active.secret !== legacy.secret))
          throw new SessionVaultError('credential_unavailable');
        // A crash between the durable write and redaction retries with the same guest.
        if (!active) await this.secure.set({ key: activeKey, value: JSON.stringify(legacy) }).catch(storageFailed);
        this.bind(legacy);
        return legacy;
      }
      if (!active || local?.playerId !== active.playerId) throw new SessionVaultError('credential_unavailable');
    } else if (active) {
      // Registration committed to Keystore just before a restart.
      this.bind(active);
    }
    return active;
  }

  private bind(credential: Credential) {
    const binding = this.secure ? { playerId: credential.playerId } : credential;
    this.storage.setItem(credentialKey, JSON.stringify(binding));
  }

  async prepareRegistration() {
    // A missing preferences entry can be read even when Android Keystore cannot encrypt.
    if (this.secure) await this.secure.set({ key: activeKey, value: registrationMarker }).catch(storageFailed);
  }

  async install(credential: Credential, epoch?: string) {
    if (this.secure)
      await this.secure.set({ key: activeKey, value: JSON.stringify({ ...credential, epoch }) }).catch(storageFailed);
    this.bind(credential);
  }

  async stage(credential: Credential, epoch: string) {
    if (!this.secure) return;
    await this.secure.set({ key: stagedKey, value: JSON.stringify({ ...credential, epoch }) }).catch(storageFailed);
  }

  async readStaged(epoch: string): Promise<Credential> {
    if (this.secure) {
      // Replay also works after the staging slot was cleared but the journal survived.
      for (const key of [stagedKey, activeKey]) {
        const raw = (await this.secure.get({ key }).catch(storageFailed)).value;
        if (raw == null) continue;
        const value = parseRecord(raw);
        if (value?.epoch === epoch) return readCredential(value);
      }
    }
    throw new SessionVaultError('credential_unavailable');
  }

  async clearStage() {
    if (this.secure) await this.secure.remove({ key: stagedKey }).catch(storageFailed);
  }

  private retainedKey(playerId: string) {
    if (!/^p-[a-z0-9]{3,32}$/.test(playerId)) throw new SessionVaultError('credential_unavailable');
    return ACCOUNT_PREFIX + '.session.local.v1.' + playerId;
  }

  async retain(credential: Credential) {
    const key = this.retainedKey(credential.playerId), value = JSON.stringify(credential);
    if (this.secure) await this.secure.set({ key, value }).catch(storageFailed);
    else this.storage.setItem(key, value);
  }

  async retained(playerId: string) {
    const key = this.retainedKey(playerId);
    const raw = this.secure ? (await this.secure.get({ key }).catch(storageFailed)).value : this.storage.getItem(key);
    if (!raw) throw new SessionVaultError('credential_unavailable');
    const credential = readCredential(parseRecord(raw));
    if (credential.playerId !== playerId) throw new SessionVaultError('credential_unavailable');
    return credential;
  }

  async forgetRetained(playerId: string) {
    const key = this.retainedKey(playerId);
    if (this.secure) await this.secure.remove({ key }).catch(storageFailed);
    else this.storage.removeItem(key);
  }

  async resumeWithoutBearer(playerId: string | null) {
    if (this.secure) await this.secure.remove({ key: activeKey }).catch(storageFailed);
    if (playerId) this.storage.setItem(credentialKey, JSON.stringify({ playerId }));
    else this.storage.removeItem(credentialKey);
  }

  async clearDeleted() {
    if (this.secure) {
      await this.secure.remove({ key: activeKey }).catch(storageFailed);
      await this.clearStage();
    }
  }
}
