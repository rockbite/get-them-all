import { LteRuntime } from '../../../vendor/lte-runner/src/runtime';
import type { LtePromo } from '../../../vendor/lte-runner/src/runtime/types';
import { evacuationTuning, type EvacuationPolicy } from '../content/evacuationTuning';
import { BigNumber } from '../../game-data/BigNumber';
import { Decimal, toGame } from './EventAmounts';
import { offerCardEffect } from './offerCardEffect';
import { offerDropTable, possibleReward } from './offerDropTable';
import type { EventReward } from './EventReadModel';
import { opening } from './boxOpening';
import { eventOfferStoreQuote } from '../../platform/billing/EventOfferProducts';
import type { StorePlatform, StoreProduct } from '../../platform/billing/StoreAdapter';

export interface OfferCheckout {
  contextId: string;
  productId: string;
  crateId: string;
  /** Installation that opened the store sheet; older Android saves have no owner. */
  owner?: string;
  pendingApproval?: boolean;
  transactionId?: string;
}
interface Activation {
  checkout?: OfferCheckout;
  at: number;
  superseded?: boolean;
  seen?: boolean;
  reminded?: boolean;
  bought?: boolean;
}
export interface EventOffersSave {
  activations: Record<string, Activation>;
  guide?: { offerId: string; targets: string[] };
}
export interface OfferSummary {
  id: string;
  closing?: boolean;
  expiresAtMs: number;
  valueMultiplier: number;
  presentation: 'initial' | 'reminder' | null;
  purchase: 'gems' | 'test' | 'unavailable';
  gems?: BigNumber;
  storeReference?: string;
  autoOpen?: boolean;
  showWithoutQuote?: boolean;
  businessId: string | null;
  goalId: string | null;
  milestoneIndex: number;
}
export interface ClosingOfferColumn {
  offer: OfferSummary;
  claimed: boolean;
  rewards: EventReward[];
}
export class EventOffers {
  state: EventOffersSave;
  private readonly definitions: readonly LtePromo[];
  private readonly tracks = new Map<number, LtePromo[]>();
  private readonly closing: LtePromo[];
  private readonly closingRewards = new Map<string, EventReward[]>();
  constructor(
    private readonly runtime: LteRuntime,
    private readonly now: () => number,
    private readonly endsAt: () => number,
    saved?: EventOffersSave,
    private readonly testPurchases = false,
    private readonly policy: EvacuationPolicy = evacuationTuning(runtime.balance).policy ?? {},
  ) {
    this.state = structuredClone(saved ?? { activations: {} });
    this.definitions = runtime.balance.monetization.promos.filter(
      (p) => p.availableSeason === 0 && !p.externalActivation && !!p.crateId,
    );
    this.closing = this.definitions.filter(p => p.endWindowSeconds !== undefined);
    if (this.policy.fixedClosingOffers) {
      for (const promo of this.closing) {
        const crate = runtime.balance.crates.find(row => row.id === promo.crateId);
        if (!crate?.sourcePayloads || crate.sourceCardDraws) throw new Error('Missing fixed closing rewards: ' + promo.id);
        // The sale advertises the authored cards, including the first card that unlocks a manager.
        this.closingRewards.set(promo.id, crate.sourcePayloads.map((row): EventReward => {
          if (row.type === 'uc') return {kind: 'blue-cash', amount: toGame(new Decimal(row.amount), new BigNumber())};
          if (row.type === 'mcard' && row.target && row.count.min === row.count.max)
            return {kind: 'manager-card', id: row.target, amount: new BigNumber().set(row.count.min)};
          throw new Error('Unsupported closing reward in ' + promo.id);
        }));
      }
    }
    for (const p of this.definitions) {
      if (p.trackIndex === undefined) continue;
      const track = this.tracks.get(p.trackIndex) ?? [];
      track.push(p);
      this.tracks.set(p.trackIndex, track);
    }
    for (const track of this.tracks.values()) track.sort((a, b) => a.trackOrder! - b.trackOrder!);
    for (const p of this.definitions) if (p.startImmediately) this.activate(p);
  }
  private activate(p: LtePromo, at = this.now()) {
    if (at >= this.endsAt() || this.state.activations[p.id]) return;
    if (p.trackIndex !== undefined) {
      const track = this.tracks.get(p.trackIndex)!;
      if (track.some(other => other.trackOrder! > p.trackOrder! && this.state.activations[other.id])) return;
      for (const other of track) {
        const previous = this.state.activations[other.id];
        if (previous) previous.superseded = true;
      }
    }
    this.state.activations[p.id] = { at };
  }
  private advanceClock() {
    const now = this.now(), end = this.endsAt();
    if (now >= end) return;
    for (const p of this.closing) {
      const start = end - p.endWindowSeconds! * 1000;
      if (now >= start) this.activate(p, start);
    }
    // On re-entry, start the next track offer with its full timer.
    for (const track of this.tracks.values()) {
      for (let i = 0; i < track.length - 1; i++) {
        const current = track[i], activation = this.state.activations[current.id];
        if (!activation || activation.superseded || activation.bought) continue;
        const expiry = activation.at + current.durationSeconds * 1000;
        if (now >= expiry) this.activate(track[i + 1], now);
      }
    }
  }
  station(id: string, before: number, level: number) {
    this.advanceClock();
    for (const p of this.definitions) {
      const trigger = (p.businessTriggerLevel ?? 0) + 1;
      if (p.businessTriggerId !== id || before >= trigger || level < trigger) continue;
      const current = this.state.activations[p.id], now = this.now();
      if (p.trackIndex !== undefined && current && !current.bought && !current.superseded &&
          now < current.at + p.durationSeconds * 1000) {
        // Reaching the station trigger refreshes a pack already reached by timeout or purchase.
        current.at = now;
      } else this.activate(p, now);
    }
  }
  goals() {
    const active = new Set(
      (['easy', 'medium', 'hard'] as const).map((lane) => this.runtime.goals.getActiveGoal(lane)?.goal.id),
    );
    for (const p of this.definitions) if (p.goalTriggerId && active.has(p.goalTriggerId)) this.activate(p);
  }
  milestones(before: number, reached: number) {
    for (const p of this.definitions)
      if (p.milestoneTriggerIndex >= before && p.milestoneTriggerIndex < reached) this.activate(p);
  }
  private table(p: LtePromo) {
    return offerDropTable(
      this.runtime,
      this.runtime.balance.crates.find((c) => c.id === p.crateId),
    );
  }
  private view(p: LtePromo, includeClaimed = false): OfferSummary | null {
    const s = this.state.activations[p.id];
    if (!s || (s.bought && !includeClaimed) || s.superseded || !this.table(p)) return null;
    const closing = this.closingRewards.has(p.id);
    const end = this.endsAt(), now = this.now();
    const start = closing ? end - p.endWindowSeconds! * 1000 : s.at;
    const expiresAtMs = closing ? end : Math.min(end, s.at + p.durationSeconds * 1000);
    if (now < start || now >= expiresAtMs) return null;
    const cost = new Decimal(p.currencyCost);
    const gems =
      p.purchaseCurrencyType === 1 && cost.isInteger() && cost.gt(0) ? toGame(cost, new BigNumber(), 'up') : undefined;
    return {
      id: p.id,
      closing,
      autoOpen: this.policy.autoOpenImmediateOffers === true && p.startImmediately === true && !s.seen,
      showWithoutQuote: this.policy.showOffersWithoutQuote,
      valueMultiplier: Number(p.purchaseValueMultiplier),
      storeReference: p.purchaseCurrencyType === 4 ? p.purchaseReferenceName : undefined,
      businessId: p.businessTriggerId,
      goalId: p.goalTriggerId,
      milestoneIndex: p.milestoneTriggerIndex,
      expiresAtMs,
      presentation: s.bought ? null : !s.seen
        ? 'initial'
        : !s.reminded && p.reminderAfterSeconds > 0 && now >= s.at + p.reminderAfterSeconds * 1000
          ? 'reminder'
          : null,
      purchase: gems ? 'gems' : this.testPurchases && p.purchaseCurrencyType === 4 ? 'test' : 'unavailable',
      gems,
    };
  }
  list() {
    this.advanceClock();
    return this.definitions.flatMap((p) => this.view(p) ?? []);
  }
  closingOffersEnd(): number | null {
    if (!this.closingRewards.size) return null;
    const end = this.endsAt(), now = this.now();
    return now < end && this.closing.some(p => now >= end - p.endWindowSeconds! * 1000) ? end : null;
  }
  closingOfferColumns(): ClosingOfferColumn[] {
    if (this.closingOffersEnd() === null) return [];
    this.advanceClock();
    return this.closing.flatMap(p => {
      const offer = this.view(p, true);
      return offer ? [{offer, claimed: !!this.state.activations[p.id].bought, rewards: this.closingRewards.get(p.id)!}] : [];
    });
  }
  seen(id: string) {
    const offer = this.list().find((o) => o.id === id);
    if (!offer?.presentation) return false;
    this.state.activations[id][offer.presentation === 'initial' ? 'seen' : 'reminded'] = true;
    return true;
  }
  detail(id: string) {
    this.advanceClock();
    const p = this.definitions.find((p) => p.id === id),
      view = p && this.view(p);
    if (!p?.crateId || !view) return null;
    const table = this.table(p)!;
    // Isolate preview rolls and inventory from the live runner, including its RNG.
    const sim = new LteRuntime(
      this.runtime.balance,
      undefined,
      () => 0,
      () => 0,
      () => 0,
      this.runtime.profitMultiplier,
      this.runtime.adjustLevelPayout,
    );
    sim.restore(this.runtime.snapshot(0), 0);
    if (!table.exact) {
      const inventory = sim.snapshot(0);
      const possibleRewards = table.eligible.map((row) => possibleReward(this.runtime, row));
      // One independent counterfactual per authored row. A separate cash or unlock draw is never assumed.
      const conditionalCardEffects = possibleRewards.flatMap((reward, index) => {
        if (!reward.id || (reward.kind !== 'station-card' && reward.kind !== 'manager-card')) return [];
        sim.restore(inventory, 0);
        sim.grantCards(reward.id, table.eligible[index].quantityMin!);
        return offerCardEffect(this.runtime, sim, reward, index);
      });
      return {
        ...view,
        rewards: [] as EventReward[],
        cardEffects: [],
        conditionalCardEffects,
        drawCount: table.drawCount,
        possibleRewards,
      };
    }
    const { rewards } = opening(sim.grantCrate(p.crateId));
    const inventory = sim.snapshot(0);
    const cardEffects = rewards.flatMap((reward, index) => {
      sim.restore(inventory, 0);
      return offerCardEffect(this.runtime, sim, reward, index);
    });
    return {
      ...view,
      rewards,
      cardEffects,
      conditionalCardEffects: [],
      drawCount: table.drawCount,
      possibleRewards: [] as EventReward[],
    };
  }
  storeQuote(summary: string | OfferSummary, platform: StorePlatform, products: readonly StoreProduct[]) {
    const offer = typeof summary === 'string' ? this.list().find(o => o.id === summary) : summary;
    return eventOfferStoreQuote(this.runtime.balance.id, offer?.storeReference, platform, products);
  }
  reserveQuoted(id: string, quote: StoreProduct, contextId: string, platform: StorePlatform, owner?: string) {
    if (!quote.supportsPurchaseContext || !this.storeQuote(id, platform, [quote]) || (platform === 'ios' && !owner)) return null;
    // An older Android reservation has no StoreKit owner; never charge it again on iOS.
    if (platform === 'ios' && this.state.activations[id]?.checkout && !this.state.activations[id].checkout!.owner) return null;
    return this.reserve(id, quote.productId, contextId, owner);
  }
  reserve(id: string, productId: string, contextId: string, owner?: string) {
    this.advanceClock();
    const p = this.definitions.find(p => p.id === id);
    if (!p?.crateId || !this.view(p)?.storeReference) return null;
    const activation = this.state.activations[id];
    const checkout = activation.checkout ??= { contextId, productId, crateId: p.crateId, ...(owner && { owner }) };
    return checkout.productId === productId && (!checkout.owner || checkout.owner === owner) ? checkout.contextId : null;
  }
  cancel(id: string, contextId: string) {
    const activation = this.state.activations[id];
    if (activation?.checkout?.contextId !== contextId || activation.bought) return false;
    delete activation.checkout;
    return true;
  }
  pending(id: string, contextId: string) {
    const checkout = this.state.activations[id]?.checkout;
    if (!checkout || checkout.contextId !== contextId || checkout.transactionId) return false;
    checkout.pendingApproval = true;
    return true;
  }
  fulfill(id: string, productId: string, contextId: string, transactionId: string) {
    this.advanceClock();
    const activation = this.state.activations[id];
    const checkout = activation?.checkout;
    const promo = this.definitions.find(p => p.id === id);
    if (!checkout || !transactionId || checkout.contextId !== contextId || checkout.productId !== productId ||
        !promo?.crateId || promo.crateId !== checkout.crateId || activation.bought) return null;
    checkout.transactionId = transactionId;
    return this.grant(id, checkout.crateId);
  }
  buy(id: string, spend: (price: Decimal) => boolean) {
    this.advanceClock();
    const p = this.definitions.find(p => p.id === id);
    const offer = p && this.view(p);
    if (!p?.crateId || !offer || offer.purchase === 'unavailable') return null;
    if (offer.purchase === 'gems' && !spend(new Decimal(p.currencyCost))) return null;
    return this.grant(id, p.crateId);
  }
  private grant(id: string, crateId: string) {
    // The economy transaction saves both this reservation and its grant, and rolls both back on failure.
    this.state.activations[id].bought = true;
    const result = opening(this.runtime.grantCrate(crateId));
    const promo = this.definitions.find(p => p.id === id)!;
    if (promo.trackIndex !== undefined && !this.state.activations[id].superseded) {
      const track = this.tracks.get(promo.trackIndex)!;
      const next = track[track.indexOf(promo) + 1];
      if (next) this.activate(next);
    }
    // The guide follows the transaction's actual drops, including a weighted draw.
    const targets = result.rewards.flatMap((reward) => {
      if (!reward.id) return [];
      const status =
        reward.kind === 'station-card'
          ? this.runtime.getBusinessUpgradeStatus(reward.id)
          : reward.kind === 'manager-card'
            ? this.runtime.getManagerUpgradeStatus(reward.id)
            : null;
      return status?.canUpgrade ? [reward.id] : [];
    });
    if (targets.length) this.state.guide = { offerId: id, targets };
    return { ...result, boxKind: 'Promo' };
  }
  guide() {
    if (!this.state.guide || this.now() >= this.endsAt()) return null;
    for (const id of this.state.guide.targets) {
      const station = this.runtime.businessById.has(id);
      const status = station ? this.runtime.getBusinessUpgradeStatus(id) : this.runtime.getManagerUpgradeStatus(id);
      if (status.canUpgrade)
        return {
          offerId: this.state.guide.offerId,
          id,
          kind: station ? ('station-card' as const) : ('manager-card' as const),
          level: status.currentLevel,
          cardsRequired: toGame(status.cardsRequired!, new BigNumber()),
          blueCashRequired: toGame(status.softCurrencyRequired!, new BigNumber(), 'up'),
        };
    }
    return null;
  }
  upgraded(id: string) {
    const guide = this.state.guide;
    if (!guide) return;
    guide.targets = guide.targets.filter((target) => target !== id);
    if (!guide.targets.length) delete this.state.guide;
  }
  dismiss() {
    if (!this.state.guide) return false;
    delete this.state.guide;
    return true;
  }
}
