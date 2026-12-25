import { BigNumber } from '../../game-data/BigNumber';
import { Decimal, exactFromSave, toGame, type Exact } from './EventAmounts';

export interface TransitSave {
  version: 1;
  nextSeq: number;
  pots: [string, string][];
  batches: [number, number, string][][];
  /** When division has a remainder, a partially admitted batch can no longer infer its original unit fare. */
  units?: Record<string, string>;
}
interface Batch {
  seq: number;
  count: number;
  amount: Exact;
  unit: Exact;
}
const zero = new Decimal(0);
export class TransitLedger {
  private readonly pots: { amount: Exact; collections: Exact }[];
  private readonly batches: Batch[][];
  private nextSeq = 1;
  private pending = zero;
  private total = zero;
  revision = 0;
  constructor(stations: number, private readonly pay: (amount: Exact) => void, saved?: TransitSave,
    private readonly distributeWholeRings = false) {
    if (
      saved &&
      (saved.version !== 1 ||
        saved.pots.length !== stations ||
        saved.batches.length !== stations ||
        !Number.isSafeInteger(saved.nextSeq) ||
        saved.nextSeq < 1)
    )
      throw new Error('Invalid event transit ledger');
    this.nextSeq = saved?.nextSeq ?? 1;
    this.pots = Array.from({ length: stations }, (_, i) => ({
      amount: exactFromSave(saved?.pots[i][0] ?? '0'),
      collections: exactFromSave(saved?.pots[i][1] ?? '0'),
    }));
    const seen = new Set<number>();
    this.batches = this.pots.map((pot, i) => {
      this.total = this.total.plus(pot.amount);
      let last = 0;
      return (saved?.batches[i] ?? []).map(([seq, count, text]) => {
        if (
          !Number.isSafeInteger(count) ||
          count < 1 ||
          !Number.isSafeInteger(seq) ||
          seq <= last ||
          seq >= this.nextSeq ||
          seen.has(seq)
        )
          throw new Error('Invalid event transit batch');
        last = seq;
        seen.add(seq);
        const amount = exactFromSave(text);
        this.total = this.total.plus(amount);
        const currentUnit = amount.idiv(count);
        const unit = saved?.units?.[seq] === undefined ? currentUnit : exactFromSave(saved.units[seq]);
        if (!unit.isInteger() || unit.times(count).gt(amount)) throw new Error('Invalid event batch unit fare');
        // Older trips reserved the whole remainder for the last person. Redistribute only what is still unpaid.
        return { seq, count, amount, unit: distributeWholeRings ? currentUnit : unit };
      });
    });
  }
  collect(station: number, amount: Exact, collections: Exact) {
    const pot = this.pots[station];
    pot.amount = pot.amount.plus(amount);
    pot.collections = pot.collections.plus(collections);
    this.total = this.total.plus(amount);
    this.revision++;
  }
  potIsEmpty(i: number) {
    return this.pots[i].amount.isZero();
  }
  maxDispatch(i: number, bound: number) {
    if (this.distributeWholeRings) return bound;
    return Decimal.minimum(bound, Decimal.maximum(1, this.pots[i].amount.integerValue(Decimal.ROUND_DOWN))).toNumber();
  }
  oldestSequence(i: number) {
    return this.batches[i][0]?.seq;
  }
  unpaid(i: number) {
    return this.batches[i].reduce((count, b) => count + b.count, 0);
  }
  dispatch(i: number, walkers: number) {
    const pot = this.pots[i],
      batches = this.batches[i];
    if (this.potIsEmpty(i)) return;
    if (!Number.isSafeInteger(walkers) || walkers < 0) throw new Error('Invalid event dispatch');
    if (walkers > 0) batches.push({ seq: this.nextSeq++, count: walkers, amount: pot.amount, unit: pot.amount.idiv(walkers) });
    else {
      const last = batches[batches.length - 1];
      if (!last) throw new Error('No event batch to merge');
      last.amount = last.amount.plus(pot.amount);
      last.unit = last.amount.idiv(last.count);
    }
    pot.amount = pot.collections = zero;
    this.revision++;
  }
  discardResting(i: number, remaining: number) {
    const pot = this.pots[i];
    const lost = this.fare(pot.amount, pot.amount.idiv(remaining), remaining, 1);
    pot.amount = pot.amount.minus(lost);
    if (remaining === 1) pot.collections = zero;
    this.total = this.total.minus(lost);
    this.revision++;
  }
  addWalkers(i: number, walkers: number, fare: BigNumber) {
    if (!walkers) return;
    const unit = exactFromSave(fare.toIntegerString()), amount = unit.times(walkers);
    this.batches[i].push({seq:this.nextSeq++, count:walkers, amount, unit});
    this.total = this.total.plus(amount);
    this.revision++;
  }
  admit(i: number, walkers: number, out: BigNumber) {
    const paid = this.remove(i,walkers);
    this.pending = this.pending.plus(paid);
    return toGame(paid,out);
  }
  discard(i: number, walkers: number) { this.remove(i,walkers); }
  private fare(amount: Exact, unit: Exact, remaining: number, count: number) {
    if (count === remaining) return amount;
    const base = unit.times(count);
    if (!this.distributeWholeRings) return base;
    // Give the first passengers one extra whole ring each. Any fraction stays on the last rider.
    const extra = amount.minus(unit.times(remaining)).integerValue(Decimal.ROUND_DOWN);
    return base.plus(Decimal.minimum(count, extra));
  }
  private remove(i: number, walkers: number) {
    if (!Number.isSafeInteger(walkers) || walkers < 0 || walkers > this.unpaid(i))
      throw new Error('Event admission exceeds unpaid walkers');
    let paid = zero;
    const batches = this.batches[i];
    while (walkers > 0) {
      const batch = batches[0],
        count = Math.min(walkers, batch.count);
      const amount = this.fare(batch.amount, batch.unit, batch.count, count);
      paid = paid.plus(amount);
      batch.amount = batch.amount.minus(amount);
      batch.count -= count;
      if (!batch.count) batches.shift();
      walkers -= count;
    }
    this.total = this.total.minus(paid);
    this.revision++;
    return paid;
  }
  flush() {
    if (this.pending.isZero()) return;
    const amount = this.pending;
    this.pending = zero;
    this.pay(amount);
  }
  settleAll() {
    this.pending = this.pending.plus(this.total);
    this.total = zero;
    for (const pot of this.pots) pot.amount = pot.collections = zero;
    for (const batches of this.batches) batches.length = 0;
    this.revision++;
    this.flush();
  }
  inTransit(out: BigNumber) {
    return toGame(this.total, out);
  }
  snapshot(): TransitSave {
    const units = Object.fromEntries(
      this.batches
        .flat()
        .filter((b) => !b.unit.eq(b.amount.idiv(b.count)))
        .map((b) => [b.seq, b.unit.toFixed()]),
    );
    return {
      version: 1,
      nextSeq: this.nextSeq,
      ...(Object.keys(units).length ? { units } : {}),
      pots: this.pots.map((p) => [p.amount.toFixed(), p.collections.toFixed()]),
      batches: this.batches.map((row) => row.map((b) => [b.seq, b.count, b.amount.toFixed()])),
    };
  }
}
