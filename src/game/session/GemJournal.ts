import { BigNumber } from '../../game-data/BigNumber';
import { uniqueId } from '../../platform/UniqueId';
import type { PlayerData, PlayerSave } from '../../storage/PlayerSave';
import type { EventSaveStore } from '../../lte/save/EventSaveStore';

export interface GemWallet {
  readonly gems: BigNumber;
  onChange(listener: () => void): () => void;
}
/** Existing saves default to a gem transfer. Ticket spends carry the event's original owner as well. */
export interface GemTransfer {
  id: string;
  occurrenceId: string;
  delta: string;
  currency?: 'adTickets';
  playerId?: string;
}

export function readGemTransfer(value: unknown): GemTransfer | undefined {
  if (value == null) return;
  const slot = value as GemTransfer;
  if (!slot.id || !slot.occurrenceId || typeof slot.delta !== 'string') throw new Error('Invalid gem transfer');
  if (slot.currency !== undefined && (slot.currency !== 'adTickets' || !slot.playerId))
    throw new Error('Invalid event currency transfer');
  BigNumber.fromSaveString(slot.delta);
  return slot;
}

export function recoverGemTransfer(save: PlayerSave, store: EventSaveStore, playerId: string) {
  const data = save.load(), slot = data.lteGemTransfer;
  if (!slot) return;
  const record = store.load(slot.playerId ?? playerId, slot.occurrenceId);
  if (!record || record.lifecycle === 'settled' || record.lastGemTransferId !== slot.id) {
    const restored = data[slot.currency ?? 'gems'].sub(BigNumber.fromSaveString(slot.delta));
    if (slot.currency === 'adTickets') restored.round();
  }
  delete data.lteGemTransfer;
  save.write(data);
}

export class GemJournal implements GemWallet {
  private listeners = new Set<() => void>();
  private announced: BigNumber;
  constructor(private data: PlayerData, private flush: () => void) {
    this.announced = new BigNumber().set(data.gems);
  }
  get gems() { return this.data.gems; }
  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  announce() {
    if (this.announced.compareTo(this.gems) === 0) return;
    this.announced.set(this.gems);
    // The wallet was already saved. A view failing to refresh cannot roll back that transaction.
    for (const listener of this.listeners) {
      try { listener(); }
      catch (error) { console.warn('Gem balance listener failed.', error); }
    }
  }
  clear() {
    if (!this.data.lteGemTransfer) return;
    delete this.data.lteGemTransfer;
    this.flush();
  }
  transfer(occurrenceId: string, gems: BigNumber, writeEvent: (id: string) => void) {
    this.commit('gems', gems, occurrenceId, undefined, writeEvent);
  }
  spendTicket(playerId: string, occurrenceId: string, writeEvent: (id: string) => void) {
    if (!playerId || this.data.adTickets.compareToNumber(1) < 0) throw Error('Ad ticket unavailable.');
    const remaining = new BigNumber().set(this.data.adTickets).sub(1).round();
    this.commit('adTickets', remaining, occurrenceId, playerId, writeEvent);
  }
  private commit(currency: 'gems' | 'adTickets', next: BigNumber, occurrenceId: string,
    playerId: string | undefined, writeEvent: (id: string) => void) {
    this.clear();
    const old = this.data[currency], id = uniqueId();
    this.data.lteGemTransfer = { id, occurrenceId, delta: currency === 'adTickets' ? '-1e0' : new BigNumber().set(next).sub(old).toSaveString(),
      ...(currency === 'adTickets' ? {currency, playerId} : {}) };
    this.data[currency] = new BigNumber().set(next);
    try { this.flush(); writeEvent(id); }
    catch (error) {
      this.data[currency] = old;
      this.clear();
      throw error;
    }
    // A committed event cannot be rolled back if clearing the receipt fails.
    try { this.clear(); } catch { /* Recovery verifies the event receipt on launch. */ }
  }
}
