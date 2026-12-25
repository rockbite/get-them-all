import type { BigNumber } from '../../game-data/BigNumber';
import type { GemJournal } from '../../game/session/GemJournal';
import type { EventEconomy } from '../economy/EventEconomy';
import type { EventSave } from './EventSave';
import type { EventSaveStore } from './EventSaveStore';

export class EventPersistence {
  private timer?: ReturnType<typeof setTimeout>;
  error?: unknown;
  constructor(readonly record: EventSave, private economy: EventEconomy, private store: EventSaveStore, private journal: GemJournal) {}
  commit = (change?: {gems: BigNumber}, payment?: 'ad-ticket' | 'manager-upgrade') => {
    const managerPurchase = payment === 'manager-upgrade';
    if (managerPurchase) this.store.requireCurrentAccount();
    const record = this.record;
    const snapshot = this.economy.save(Math.floor(record.paidThroughMs));
    const write = (id = record.lastGemTransferId) => {
      this.store.write({ ...record, economy: snapshot, lastGemTransferId: id }, managerPurchase);
      record.economy = snapshot;
      record.lastGemTransferId = id;
    };
    try {
      if (payment === 'ad-ticket') {
        if (change) throw Error('A ticket reward cannot also spend gems');
        this.journal.spendTicket(record.playerId, record.occurrenceId, write);
      } else if (change) this.journal.transfer(record.occurrenceId, change.gems, write);
      else write();
      this.error = undefined;
      this.dispose();
    } catch (error) { this.error = error; throw error; }
  };
  markDirty = () => {
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      try { this.commit(); } catch { this.markDirty(); }
    }, 2000);
  };
  dispose() { clearTimeout(this.timer); this.timer = undefined; }
}
