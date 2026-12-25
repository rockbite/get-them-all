import { legacyTicketJournalPrefix } from '../accounts/AccountActions';
import type { GameSession } from '../game/GameSession';
import { BigNumber } from '../game-data/BigNumber';
import { credentialKey } from '../lte/net/PlayerCredential';
import { EventSaveStore } from '../lte/save/EventSaveStore';
import { uniqueId } from '../platform/UniqueId';
import { AccountEpoch, accountEpochKey } from '../storage/accountEpoch';
import { SAVE_KEY } from '../storage/playerSaveScope';

export interface LegacyTicketBalance { receiptId: string; remaining: string; revision: number }
export interface LegacyTicketOperation extends LegacyTicketBalance {
  status: 'reserved' | 'committed' | 'refunded' | 'exhausted';
}
export interface LegacyTicketApi {
  read(): Promise<LegacyTicketBalance | null>;
  reserve(receiptId: string, operationId: string): Promise<LegacyTicketOperation>;
  settle(receiptId: string, operationId: string, committed: boolean): Promise<LegacyTicketOperation>;
}

interface Pending {
  operationId: string;
  epoch: string | null;
  phase: 'reserving' | 'delivering' | 'committed' | 'refunded';
  occurrenceId?: string;
}

/** Local storage journals only this installation's unfinished redemption. The server owns the tickets. */
export class LegacyTicketWallet {
  private latest?: LegacyTicketBalance;
  private readonly epoch: AccountEpoch;
  private tail = Promise.resolve();
  constructor(private game: GameSession, private storage: Storage, private api: LegacyTicketApi) {
    this.epoch = new AccountEpoch(storage);
  }

  refresh() {
    return this.exclusive(async () => {
      const wallet = await this.api.read();
      this.epoch.requireCurrent();
      if (!wallet) {
        this.latest = undefined;
        this.game.legacyAdTickets.reset();
        return;
      }
      this.update(wallet);
      await this.recover(wallet.receiptId, this.owner());
    });
  }

  redeem(occurrenceId: string | undefined, grant: (id: string) => boolean) {
    return this.exclusive(async () => {
      this.epoch.requireCurrent();
      if (!this.latest) return false;
      const { receiptId } = this.latest, owner = this.owner();
      await this.recover(receiptId, owner);
      const key = this.key(receiptId, owner);
      const pending: Pending = { operationId: uniqueId(), occurrenceId, epoch: this.storage.getItem(accountEpochKey), phase: 'reserving' };
      this.storage.setItem(key, JSON.stringify(pending));
      const result = await this.api.reserve(receiptId, pending.operationId);
      this.epoch.requireCurrent();
      this.update(result);
      if (result.status !== 'reserved') {
        this.storage.removeItem(key);
        return false;
      }
      pending.phase = 'delivering';
      this.storage.setItem(key, JSON.stringify(pending));
      let granted = false;
      try { granted = grant(pending.operationId); }
      catch {
        // A reward callback may throw after its save has committed.
        granted = this.delivered(pending, owner);
      }
      pending.phase = granted ? 'committed' : 'refunded';
      this.storage.setItem(key, JSON.stringify(pending));
      // The reward is durable. An interrupted settlement retries from this journal on the next call.
      try { await this.recover(receiptId, owner); } catch { this.unavailable(); }
      return granted;
    });
  }

  private async recover(receiptId: string, owner: string) {
    const key = this.key(receiptId, owner), raw = this.storage.getItem(key);
    if (!raw) return;
    const pending: Pending = JSON.parse(raw);
    const committed = pending.phase === 'committed' || (pending.phase === 'delivering' && this.delivered(pending, owner));
    const result = await this.api.settle(receiptId, pending.operationId, committed);
    this.epoch.requireCurrent();
    this.update(result);
    if (result.status === 'reserved') throw Error('Ticket settlement pending.');
    this.storage.removeItem(key);
  }

  private delivered(pending: Pending, owner: string) {
    // Restoring a backup may remove local evidence of a reward that was already saved.
    if (this.storage.getItem(accountEpochKey) !== pending.epoch) return true;
    if (!pending.occurrenceId) {
      const campaign = JSON.parse(this.storage.getItem(SAVE_KEY) ?? 'null');
      return campaign?.lastLegacyTicketGrant === pending.operationId;
    }
    const event = new EventSaveStore(this.storage).load(owner, pending.occurrenceId);
    // A trimmed/settled event has discarded its reward history.
    if (!event || event.lifecycle === 'settled') return true;
    const economy = event.economy, id = pending.operationId;
    return economy.lastAdBoostGrant === id || economy.lastBlueCashAdGrant === id ||
      ['action/', 'boost/', 'blue/'].some(prefix => economy.earlierAdGrants?.includes(prefix + id));
  }

  private update(wallet: LegacyTicketBalance) {
    if (this.latest?.receiptId === wallet.receiptId && this.latest.revision > wallet.revision) return;
    const balance = BigNumber.fromSaveString(wallet.remaining);
    this.latest = wallet;
    this.game.legacyAdTickets.set(balance);
    this.game.revision++;
  }

  private unavailable() {
    this.game.legacyAdTickets.reset();
    this.game.revision++;
  }

  private owner() {
    const credential = JSON.parse(this.storage.getItem(credentialKey) ?? 'null');
    if (typeof credential?.playerId !== 'string' || !credential.playerId) throw Error('Ticket account unavailable.');
    return credential.playerId as string;
  }

  private key(receiptId: string, owner: string) {
    return legacyTicketJournalPrefix(owner) + receiptId;
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = () => globalThis.navigator?.locks
      ? navigator.locks.request('get-them-out:legacy-ticket-spend', work) : work();
    const result = this.tail.then(run).catch(error => {
      // Ordinary tickets and rewarded video remain usable when the service is unreachable.
      this.unavailable();
      throw error;
    });
    this.tail = result.then(() => {}, () => {});
    return result;
  }
}
