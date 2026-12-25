import { AccountEpoch } from '../../storage/accountEpoch';
import { parseCredential, type Credential } from '../contract/players';
import { credentialKey, deletionKey, restoreKey, SessionVault, SessionVaultError, withSessionLock, type LteStorage } from './SessionVault';
export type { Credential } from '../contract/players';
export { credentialKey, type LteStorage } from './SessionVault';

export class PlayerCredential {
  private readonly epoch: AccountEpoch;
  private pending: Promise<Credential> | null = null;
  private current: Credential | null = null;
  private registered: Credential | null = null;
  private boundPlayer: string | null;
  constructor(
    private storage: LteStorage,
    private register: () => Promise<unknown>,
    private vault = new SessionVault(storage),
  ) {
    this.epoch = new AccountEpoch(storage);
    this.boundPlayer = vault.playerId;
  }
  get playerId() { return this.current?.playerId ?? this.boundPlayer; }
  get protected() { return this.vault.protected; }

  private requireActive() {
    this.epoch.requireCurrent();
    if (this.storage.getItem(restoreKey) || this.storage.getItem(deletionKey))
      throw Error('Your account has changed. Reopen the game.');
  }

  ensure(): Promise<Credential> {
    this.requireActive();
    if (this.current) return Promise.resolve(this.current);
    return this.pending ??= withSessionLock(async () => {
      this.requireActive();
      const saved = await this.vault.read();
      this.requireActive();
      if (saved) return this.current = saved;
      if (!this.registered) {
        await this.vault.prepareRegistration();
        this.requireActive();
        this.registered = parseCredential(await this.register());
      }
      this.requireActive();
      await this.vault.install(this.registered);
      this.requireActive();
      this.current = this.registered;
      this.registered = null;
      return this.current;
    }).finally(() => { this.pending = null; });
  }

  async captureScope(): Promise<() => Promise<void>> {
    const origin = await withSessionLock(async () => {
      this.requireActive();
      const bound = this.vault.playerId;
      if (this.current && bound !== this.current.playerId) throw Error('Your account has changed. Reopen the game.');
      if (!bound || !await this.vault.lostBearerFor(bound)) {
        // Complete legacy migration before capturing the identity for a provider callback.
        const saved = await this.vault.read();
        this.boundPlayer = saved?.playerId ?? bound;
        if (this.current && (this.current.playerId !== saved?.playerId || this.current.secret !== saved.secret))
          throw Error('Your account has changed. Reopen the game.');
      }
      return this.vault.scope();
    });
    const check = async () => {
      this.requireActive();
      if (origin !== await this.vault.scope()) throw Error('Your account has changed. Reopen the game.');
      this.requireActive();
    };
    await check();
    return check;
  }

  clear() {
    this.requireActive();
    if (this.protected) throw new SessionVaultError('credential_unavailable');
    this.current = this.registered = null;
    this.boundPlayer = null;
    this.storage.removeItem(credentialKey);
  }
}
