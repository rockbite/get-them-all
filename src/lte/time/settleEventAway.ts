import type { EventEconomy } from '../economy/EventEconomy';
import type { EventSave } from '../save/EventSave';
import { uniqueId } from '../../platform/UniqueId';
import { BigNumber } from '../../game-data/BigNumber';

export function settleEventAway(economy: Pick<EventEconomy,'creditAway'>, save: Pick<EventSave,'endsAtMs'|'paidThroughMs'>, now: number) {
  const until = Math.min(now, save.endsAtMs);
  if (until <= save.paidThroughMs) return;
  const credit = economy.creditAway((until - save.paidThroughMs) / 1000);
  save.paidThroughMs = until;
  return { ...credit, ended: until === save.endsAtMs };
}
export function recordAway(save: EventSave, credit: ReturnType<typeof settleEventAway>) {
  if (!credit || (!save.report && (credit.seconds < 180 || credit.rings.compareToNumber(0) <= 0))) return;
  const old = save.report;
  const rings = old ? BigNumber.fromSaveString(old.rings) : new BigNumber();
  save.report = { id: old?.id ?? uniqueId(), seconds: (old?.seconds ?? 0) + Math.floor(credit.seconds),
    rings: rings.add(credit.rings).toSaveString(), ended: credit.ended || !!old?.ended };
}
