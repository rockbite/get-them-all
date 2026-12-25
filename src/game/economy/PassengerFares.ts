import { BigNumber } from '../../game-data/BigNumber';
import { vipRescueFraction } from '../vault/VaultCatalog';
import type { LevelRun } from './LevelRun';

/** The multiplier preserves passenger bonuses while the station's base fare changes. */
export type SavedPassengerFares = [people: number, unitFare: string, role?: VipRole | 2, bonus?: string | number, quality?: number, multiplier?: string][][];
export const enum VipRole { Ordinary, Vip }

export interface PassengerFare {
  readonly station: number;
  readonly unitFare: BigNumber;
  /** Fixed trip/quality bonuses. Only legacy fares without an open source station omit this. */
  readonly multiplier?: BigNumber;
  revision: number;
  readonly role: VipRole;
  /** Quality roll before trip, tip and door factors. Absent on ordinary and legacy quotes. */
  readonly quality?: number;
  /** Fraction on old individually marked fares. New VIPs carry a fixed batch bonus. */
  readonly extra: number;
  readonly rescueBonus?: BigNumber;
  people: number;
  unassigned: number;
}
export interface FareCarrier {
  farePaid?: boolean;
  fare?: PassengerFare;
  /** Other logical passengers represented by the same physical admission. */
  additionalFares?: PassengerFare[];
}
interface VaultFares { effect(id: 'vip' | 'piggy'): number }
interface StationQuotes { revision: number; quotes: { factor: number; quality: number; fare: PassengerFare }[] }

export interface VipManifest {
  fraction: number;
  /** Total ordinary fares already released from this trip. */
  releasedValue: BigNumber;
}

/** Fling tips round the ordinary fare before the fractional rescue bonus is applied. */
export function fareForPassenger(unitFare: BigNumber, tip: number, out: BigNumber) {
  out.set(unitFare);
  if (tip !== 1) {
    out.mul(tip);
    if (unitFare.compareToNumber(1) >= 0) out.round();
  }
  return out;
}

/** The 8-passenger guarantee and the 10-passenger Outbreak bonus repeat every 40.
 * After one full cycle even a partial Outbreak batch contains only fares from this group. */
function addGroupedOutbreak(run: LevelRun, people: number, start: number, ordinary: BigNumber, guaranteed: BigNumber, total: BigNumber) {
  const cycles = Math.max(0, Math.floor(people / 40) - 1);
  let remaining = people - 40 * cycles, untilGuaranteed = 7 - start;
  while (remaining > untilGuaranteed) {
    if (untilGuaranteed) run.addOutbreakBonus(untilGuaranteed, ordinary, total);
    run.addOutbreakBonus(1, guaranteed, total);
    remaining -= untilGuaranteed + 1;
    untilGuaranteed = 7;
  }
  if (remaining) run.addOutbreakBonus(remaining, ordinary, total);
  if (cycles) {
    const factor = BigNumber.pool(run.effects.outbreakBonus);
    const bonus = BigNumber.pool(guaranteed).mul(factor).mul(factor.set(4 * cycles));
    factor.free();
    total.add(bonus);
    bonus.free();
  }
}

/** Sum consecutive equal quotes in payment order. The eighth fare changes its quality before
 * fling rounding and income boosts. Outbreak needs the final price of each of its ten admissions. */
export function settleFareGroup(run: LevelRun, people: number, unitFare: BigNumber, total: BigNumber,
  cadence: { progress: number }, quality = 1, tip = 1, doorMultiplier?: number) {
  if (!people) return;
  const factor = BigNumber.pool(doorMultiplier ?? 1);
  const part = fareForPassenger(unitFare, tip, BigNumber.pool());
  if (doorMultiplier !== undefined && doorMultiplier !== 1) part.mul(factor);
  const floor = run.effects.eighthPassengerFare;
  const start = cadence.progress;
  const remainder = start + people % 8;
  const eighths = floor ? Math.floor(people / 8) + Math.floor(remainder / 8) : 0;
  if (floor) cadence.progress = remainder % 8;
  if (!eighths || quality >= floor) {
    if (doorMultiplier !== undefined) run.addOutbreakBonus(people, part, total);
  } else {
    const guaranteed = BigNumber.pool(unitFare).mul(factor.set(floor / quality));
    fareForPassenger(guaranteed, tip, guaranteed);
    if (doorMultiplier !== undefined && doorMultiplier !== 1) guaranteed.mul(factor.set(doorMultiplier));
    if (doorMultiplier !== undefined && run.effects.outbreakBonus)
      addGroupedOutbreak(run, people, start, part, guaranteed, total);
    total.add(guaranteed.sub(part).mul(factor.set(eighths)));
    guaranteed.free();
  }
  total.add(part.mul(factor.set(people)));
  part.free();
  factor.free();
}

/** A physical traveler owns a shared quote, repriced at payment or save after station changes. */
export class PassengerFares {
  private readonly batches: Set<PassengerFare>[];
  private readonly unpaid: number[];
  private readonly staged: FareCarrier[] = [];
  private readonly restored: PassengerFare[][];
  private readonly restoreIndex: number[];
  private readonly prices: StationQuotes[];

  constructor(private readonly run: LevelRun, queued: readonly number[], saved?: SavedPassengerFares,
    private readonly vault?: VaultFares, private readonly random: () => number = Math.random) {
    this.batches = queued.map(() => new Set());
    this.prices = queued.map(() => ({ revision: -1, quotes: [] }));
    this.unpaid = queued.slice();
    this.restoreIndex = queued.map(() => 0);
    this.restored = queued.map((count, i) => {
      let rows = this.restore(i, count, saved?.[i]);
      if (!rows) {
        if (saved?.[i]) console.warn(`Restoring ${count} passengers at station ${i} with its saved rank after an invalid fare ledger.`);
        rows = count ? [{ station: i, people: count, unassigned: count, unitFare: new BigNumber().set(run.stationValue(i)),
          multiplier: new BigNumber('1'), revision: run.revision, role: VipRole.Ordinary, extra: 0 }] : [];
      }
      for (const row of rows) this.batches[i].add(row);
      return rows;
    });
  }

  private restore(station: number, queued: number, saved?: SavedPassengerFares[number]) {
    if (!Array.isArray(saved)) return;
    const restored: PassengerFare[] = [];
    let people = 0;
    for (const row of saved) {
      if (!Array.isArray(row) || (row.length !== 2 && row.length !== 4 && row.length !== 5 && row.length !== 6)) return;
      const [count, text, savedRole = VipRole.Ordinary, bonus = 0, quality = 1, savedMultiplier] = row;
      // The first Vault saves used codes 1 and 2 for two VIP costumes.
      const role = savedRole === 2 ? VipRole.Vip : savedRole;
      const extra = typeof bonus === 'number' ? bonus : 0;
      let rescueBonus: BigNumber | undefined;
      if (!Number.isFinite(quality) || quality < 1) return;
      if (role === VipRole.Ordinary && (row.length === 4 || bonus !== 0)) return;
      if (role !== VipRole.Ordinary) {
        if (role !== VipRole.Vip) return;
        if (typeof bonus === 'string') {
          try { rescueBonus = BigNumber.fromSaveString(bonus); } catch { return; }
          if (rescueBonus.compareTo(BigNumber.ZERO) <= 0) return;
        } else if (!Number.isFinite(extra) || extra <= 0) return;
      }
      if (!Number.isSafeInteger(count) || count <= 0 || typeof text !== 'string' || text.startsWith('-')) return;
      let unitFare: BigNumber;
      try { unitFare = BigNumber.fromSaveString(text); } catch { return; }
      if (this.run.def.campaign) {
        unitFare.round();
        if (unitFare.compareToNumber(1) < 0) unitFare.set(1);
      }
      let multiplier: BigNumber | undefined;
      if (row.length === 6) {
        if (typeof savedMultiplier !== 'string' || savedMultiplier.startsWith('-')) return;
        try { multiplier = BigNumber.fromSaveString(savedMultiplier); } catch { return; }
        if (multiplier.compareTo(BigNumber.ZERO) <= 0) return;
      } else if (this.run.stationValue(station).compareTo(BigNumber.ZERO) > 0) {
        // Legacy saves only know the total fare. Preserve its relative bonus at the saved rank,
        // but an older, cheaper fare must not discount the next upgraded base or its known quality.
        multiplier = new BigNumber().set(unitFare).div(this.run.stationValue(station));
        const minimum = BigNumber.pool(quality);
        if (multiplier.lessThen(minimum)) multiplier.set(minimum);
        minimum.free();
      }
      const fare = { station, people: count, unassigned: count, unitFare, role, extra, rescueBonus, quality,
        multiplier, revision: row.length === 6 ? -1 : this.run.revision };
      this.refreshFare(fare);
      restored.push(fare);
      people += count;
    }
    return people === queued ? restored : undefined;
  }

  /** Physical outlets may partially accept a release. Bind only accepted travelers at dispatch confirmation. */
  track(body: FareCarrier, station: number, restoring = false, weight = 1) {
    body.fare = undefined;
    body.farePaid = false;
    if (body.additionalFares) body.additionalFares.length = 0;
    for (let i = 0; i < weight; i++) {
      if (!restoring) { this.staged.push(body); continue; }
      const fare = this.restored[station][this.restoreIndex[station]];
      if (!fare || !fare.unassigned) throw new Error(`Missing restored passenger from station ${station}`);
      this.bind(body, fare);
      if (!--fare.unassigned) this.restoreIndex[station]++;
    }
  }

  private bind(body: FareCarrier, fare: PassengerFare) {
    if (!body.fare) body.fare = fare;
    else if (fare.role && !body.fare.role) {
      (body.additionalFares ??= []).push(body.fare);
      body.fare = fare;
    } else (body.additionalFares ??= []).push(fare);
  }

  rollVip(): VipManifest | null {
    const chance = this.vault?.effect('vip') ?? 0;
    if (!chance || this.random() >= chance) return null;
    return { fraction: vipRescueFraction * this.vault!.effect('piggy'), releasedValue: new BigNumber() };
  }

  release(station: number, people: number, tripMultiplier = 1, vip = this.rollVip(), remaining = people) {
    if (!Number.isSafeInteger(people) || people <= 0) throw new Error(`Invalid passenger release: ${people}`);
    if (this.staged.length && this.staged.length !== people) throw new Error('Passenger dispatch and accepted body counts differ');
    const triage = this.run.consumeTriagePassengers(station, people);
    const quality = this.run.effects.changesValue;
    const cache = this.prices[station];
    if (cache.revision !== this.run.revision) {
      cache.revision = this.run.revision;
      cache.quotes.length = 0;
    }
    const bound = this.staged.length > 0;
    for (let i = 0; i < people;) {
      const base = i < triage ? tripMultiplier * (1 + this.run.effects.postUpgradeFareBonus) : tripMultiplier;
      const rolled = quality ? this.run.effects.circleMultiplier() : 1;
      const ordinary = this.quote(station, cache, base * rolled, rolled, bound);
      let count = quality ? 1 : (i < triage ? triage : people) - i;
      let fare = ordinary;
      if (vip) {
        // The last passenger carries the bonus, after every actual fare (including
        // triage and manager multipliers) is known, even on a staggered unload.
        if (remaining === people && i + count === people && count > 1) count--;
        const part = BigNumber.pool(ordinary.unitFare).mul(count);
        vip.releasedValue.add(part);
        part.free();
        if (remaining === people && i + count === people) {
          fare = { ...ordinary, people: 0, unassigned: 0, role: VipRole.Vip,
            rescueBonus: new BigNumber().set(vip.releasedValue).mul(vip.fraction) };
          if (!bound) cache.quotes.length = 0;
        }
      }
      fare.people += count;
      this.batches[station].add(fare);
      if (bound) {
        const end = i + count;
        while (i < end) this.bind(this.staged[i++], fare);
      } else i += count;
    }
    this.unpaid[station] += people;
    this.staged.length = 0;
  }

  private quote(station: number, cache: StationQuotes, factor: number, quality: number, bound: boolean) {
    // Live bodies identify their own fare. Abstract FIFO callers require consecutive runs.
    const quotes = cache.quotes;
    const first = bound ? 0 : Math.max(0, quotes.length - 1);
    for (let k = quotes.length - 1; k >= first; k--) {
      const quote = quotes[k];
      if (quote.factor === factor && quote.quality === quality) return quote.fare;
    }
    const unitFare = new BigNumber().set(this.run.stationValue(station)), multiplier = new BigNumber().set(factor);
    if (factor !== 1) unitFare.mul(multiplier).round();
    const fare = { station, unitFare, multiplier, revision: this.run.revision,
      quality, role: VipRole.Ordinary, extra: 0, people: 0, unassigned: 0 };
    if (!bound) quotes.length = 0;
    quotes.push({ factor, quality, fare });
    return fare;
  }

  settle(station: number, people: number, tip: number, out: BigNumber, cadence = this.run.guestFares) {
    return this.consume(station, people, tip, out, undefined, undefined, cadence);
  }

  settleAtDoor(station: number, people: number, tip: number, out: BigNumber, incomeMultiplier = 1, body?: FareCarrier) {
    return this.consume(station, people, tip, out, incomeMultiplier, body);
  }

  private consume(station: number, people: number, tip: number, out: BigNumber, doorMultiplier?: number, body?: FareCarrier, cadence = this.run.guestFares) {
    if (!Number.isSafeInteger(people) || people <= 0 || !(people <= this.unpaid[station]))
      throw new Error(`No released fare for ${people} people from station ${station}`);
    if (body?.farePaid) throw new Error('Passenger fare already settled');
    if (body && (!body.fare || body.fare.station !== station || people !== 1 + (body.additionalFares?.length ?? 0)))
      throw new Error('Passenger reached the exit without its complete fare');
    out.set(0);
    if (body?.fare) {
      this.pay(body.fare, 1, tip, doorMultiplier, out, cadence);
      if (body.additionalFares) for (const member of body.additionalFares) this.pay(member, 1, tip, doorMultiplier, out, cadence);
      body.farePaid = true;
    } else {
      for (const batch of this.batches[station]) {
        const take = Math.min(people, batch.people);
        this.pay(batch, take, tip, doorMultiplier, out, cadence);
        if (!(people -= take)) break;
      }
    }
    return out;
  }

  private pay(fare: PassengerFare, count: number, tip: number, doorMultiplier: number | undefined, out: BigNumber, cadence: { progress: number }) {
    if (fare.people < count) throw new Error('Passenger fare already settled');
    this.refreshFare(fare);
    settleFareGroup(this.run, count, fare.unitFare, out, cadence, fare.quality, tip, doorMultiplier);
    if (fare.rescueBonus || fare.extra) {
      const factor = BigNumber.pool(tip);
      const bonus = fare.rescueBonus ? BigNumber.pool(fare.rescueBonus).mul(factor)
        : fareForPassenger(fare.unitFare, tip, BigNumber.pool()).mul(factor.set(fare.extra));
      out.add(bonus.mul(factor.set(doorMultiplier ?? 1)).mul(factor.set(count)));
      factor.free();
      bonus.free();
    }
    this.unpaid[fare.station] -= count;
    fare.people -= count;
    if (!fare.people) this.batches[fare.station].delete(fare);
  }

  private refreshFare(fare: PassengerFare) {
    if (!fare.multiplier || fare.revision === this.run.revision) return;
    fare.unitFare.set(this.run.stationValue(fare.station));
    if (fare.multiplier.compareToNumber(1) !== 0) fare.unitFare.mul(fare.multiplier).round();
    fare.revision = this.run.revision;
  }

  snapshot(): SavedPassengerFares {
    return this.batches.map(batches => Array.from(batches, fare => {
      this.refreshFare(fare);
      const amount = fare.unitFare.toSaveString(), bonus = fare.rescueBonus?.toSaveString() ?? fare.extra;
      if (fare.multiplier) return [fare.people, amount, fare.role, bonus, fare.quality ?? 1, fare.multiplier.toSaveString()];
      if (fare.quality && fare.quality !== 1) return [fare.people, amount, fare.role, bonus, fare.quality];
      return fare.role ? [fare.people, amount, fare.role, bonus] : [fare.people, amount];
    }));
  }
}
