import { balloonDay } from '../economy/EventBalloon';
import { playerSaveKey } from '../../storage/playerSaveScope';
import { AccountEpoch } from '../../storage/accountEpoch';
import { readEventSave, type EventSave, type SettledEventSave } from './EventSave';

const prefix = playerSaveKey('lte:save:');
const keyFor = (player: string, occurrence: string) => prefix + encodeURIComponent(player) + ':' + encodeURIComponent(occurrence);
export class EventSaveStore {
  private readonly epoch: AccountEpoch;
  constructor(private storage: Storage) {
    this.epoch = new AccountEpoch(storage);
  }
  private keys(prefixToMatch: string) {
    const keys: string[] = [];
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (key?.startsWith(prefixToMatch)) keys.push(key);
    }
    return keys;
  }
  ids(player: string) {
    const start = keyFor(player, '');
    return this.keys(start).map(key => decodeURIComponent(key.slice(start.length)));
  }
  load(player: string, occurrence: string) {
    const raw = this.storage.getItem(keyFor(player, occurrence));
    return raw === null ? undefined : readEventSave(JSON.parse(raw), player, occurrence);
  }
  get accountCurrent() { return this.epoch.current; }
  requireCurrentAccount() { this.epoch.requireCurrent(); }
  write(save: EventSave | SettledEventSave, requireCurrentAccount = false) {
    if (requireCurrentAccount) this.epoch.requireCurrent();
    else if (!this.epoch.current) return;
    this.storage.setItem(keyFor(save.playerId, save.occurrenceId), JSON.stringify(save));
  }
  list(player: string) { return this.ids(player).map(id => this.load(player, id)!); }
  contentRefs(player: string) { return this.list(player).flatMap(s => s.lifecycle === 'settled' ? [] : [s.content]); }
  trimSettled(player: string, now = Date.now()) {
    if (!this.epoch.current) return;
    const records = this.list(player).filter(s => s.lifecycle === 'settled' && !s.paidOffers?.length && s.balloonClaims?.day !== balloonDay(now)).sort((a,b) => b.endsAtMs - a.endsAtMs);
    for (const s of records.slice(5)) this.storage.removeItem(keyFor(player, s.occurrenceId));
  }
  replace(player: string, records: readonly (EventSave | SettledEventSave)[]) {
    if (!this.epoch.current) return;
    const keep = new Set(records.map(record => keyFor(player, record.occurrenceId)));
    for (const record of records) this.write(record);
    for (const key of this.keys(keyFor(player, ''))) if (!keep.has(key)) this.storage.removeItem(key);
  }
}
