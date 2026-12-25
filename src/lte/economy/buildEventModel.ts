import { eventManagerRarity } from '../../game/managers/ManagerRarity';
import type { LteRuntime, TradeOfferSide, LteBonusLevel } from '../../../vendor/lte-runner/src/runtime';
import { BigNumber } from '../../game-data/BigNumber';
import { managerOffer } from './eventManagerUpgrade';
export { managerOffer } from './eventManagerUpgrade';
import { Decimal, fraction, toGame, type Exact } from './EventAmounts';
import type { EventEconomy } from './EventEconomy';
import type {
  EventManagerView,
  EventReadModel,
  EventStationView,
  EventTradeSide,
  QuestLane,
  EventQuestView,
} from './EventReadModel';

// Projection scratch is reused across refreshes. The retained model copies only into its own amounts.
const scratch: BigNumber[] = [];
let cursor = 0;
function amountSlot() {
  const index = cursor++;
  return (scratch[index] ??= new BigNumber());
}
const money = (value: Exact | string, up = false) =>
  toGame(typeof value === 'string' ? new Decimal(value) : value, amountSlot(), up ? 'up' : 'down');
const missing = (price: Exact, wallet: Exact) => Decimal.maximum(0, price.minus(wallet));
function bonus(level?: LteBonusLevel) {
  return {
    payout: Number(level?.payoutMultiplier ?? 1),
    speed: Number(level?.speedMultiplier ?? 1),
    discount: Number(level?.discountMultiplier ?? 1),
  };
}
function station(e: EventEconomy, id: string, slot: number): EventStationView {
  const r = e.runtime,
    b = r.businessById.get(id)!,
    p = r.getBusinessProgress(id),
    s = r.getBusinessStats(id),
    a = r.getAutomationStatus(id),
    c = r.getBusinessUpgradeStatus(id);
  const stars = b.active.breakpoints,
    earned = stars.filter((star) => star.level <= p.level).length,
    next = stars[earned],
    previous = stars[earned - 1];
  const walkers = e.walkers(slot),
    managerId = b.active.requiredCharacterId ?? undefined,
    manager = managerId ? r.getCharacterProgress(managerId) : undefined;
  const price = p.level < s.maxLevel ? r.purchaseCost(id, 1) : null;
  const automation: EventStationView['automation']['state'] = a.purchased
    ? 'automated'
    : !b.active.canAutoCollect
    ? 'unavailable'
    : p.level < Math.max(1, b.active.requiredBusinessLevel)
    ? 'needs-station-level'
    : manager && (!manager.owned || manager.level < b.active.requiredCharacterLevel)
    ? 'needs-manager'
    : a.cost.gt(r.cash)
    ? 'needs-rings'
    : 'available';
  return {
    id,
    slot,
    state: !p.level ? 'locked' : p.automated ? 'automated' : e.restingLoads[slot] ? 'ready' : 'running',
    level: p.level,
    maxLevel: s.maxLevel,
    cycleSeconds: s.durationSeconds,
    quote: money(s.payout),
    walkers,
    nextWalkers: e.walkers(slot, p.level + 1),
    ringsPerWalker: money(walkers ? s.payout.idiv(walkers) : new Decimal(0)),
    next: price ? { price: money(price, true), affordable: r.cash.gte(price), missing: money(missing(price, r.cash), true) } : null,
    stars: {
      earned,
      total: stars.length,
      nextLevel: next?.level,
      nextMultiplier: s.nextBreakpointMultiplier ?? undefined,
      progress: next ? (p.level - (previous?.level ?? 0)) / (next.level - (previous?.level ?? 0)) : 1,
    },
    automation: {
      state: automation,
      price: money(a.cost, true),
      missing: money(missing(a.cost, r.cash), true),
      managerId,
      managerLevelRequired: b.active.requiredCharacterLevel,
      managerLevel: manager?.level ?? 0,
      stationLevelRequired: b.active.requiredBusinessLevel,
    },
    card:
      c.blockedBy === 'unconfigured' || (c.blockedBy === 'locked' && !c.cardsRequired && c.currentLevel < c.maximumLevel)
        ? null
        : {
            level: c.currentLevel,
            maxLevel: c.maximumLevel,
            cards: c.cardsOwned.toNumber(),
            cardsRequired: c.cardsRequired?.toNumber(),
            blueCashRequired: c.softCurrencyRequired ? money(c.softCurrencyRequired, true) : undefined,
            canUpgrade: c.canUpgrade,
            blockedBy: c.blockedBy === 'soft-currency' ? 'blue-cash' : c.blockedBy,
          },
    unpaidWalkers: e.transit.unpaid(slot),
  };
}
function manager(e: EventEconomy, id: string, purchasesOpen: boolean): EventManagerView {
  const r = e.runtime,
    b = r.characterById.get(id)!,
    s = r.getManagerUpgradeStatus(id),
    binding = e.content.managers.get(id),
    offer = purchasesOpen ? managerOffer(r, id, true) : null;
  return {
    id,
    rarity: eventManagerRarity(b.rarity),
    role: binding?.role === 'lead' ? 'automation' : binding?.role === 'support' ? 'station' : binding?.role ?? 'global',
    stationId: binding?.stationSlot === undefined ? undefined : e.stationIds[binding.stationSlot],
    owned: r.getCharacterProgress(id).owned,
    level: s.currentLevel,
    maxLevel: s.maximumLevel,
    cards: s.cardsOwned.toNumber(),
    cardsRequired: s.cardsRequired?.toNumber(),
    blueCashRequired: s.softCurrencyRequired ? money(s.softCurrencyRequired, true) : undefined,
    canUpgrade: s.canUpgrade,
    blockedBy: s.blockedBy === 'soft-currency' ? 'blue-cash' : s.blockedBy,
    bonus: bonus(b.cardBonuses.find((v) => v.level === s.currentLevel)),
    nextBonus: s.nextLevel ? bonus(b.cardBonuses.find((v) => v.level === s.nextLevel)) : undefined,
    gemOffer: offer
      ? {
          managerId: id,
          level: offer.level,
          missingCards: offer.cards,
          missingBlueCash: money(offer.cash, true),
          gems: money(offer.gems, true),
          affordable: r.hardCurrency.gte(offer.gems),
          routeKey: offer.routeKey,
          stockCopies: offer.stockCopies,
          tradeId: offer.tradeId,
          tradeCardsSpent: offer.tradeCardsSpent,
          additionalOwnedBlueCash: money(offer.additionalOwnedBlueCash),
          surplusCards: offer.surplusCards,
          surplusBlueCash: money(offer.surplusBlueCash),
        }
      : undefined,
  };
}
function side(r: LteRuntime, item: TradeOfferSide): EventTradeSide {
  return {
    kind:
      item.currencyType === 3
        ? 'blue-cash'
        : item.currencyType === 1
        ? 'gems'
        : r.businessById.has(item.assetId)
        ? 'station-card'
        : 'manager-card',
    id: item.assetId ?? undefined,
    quantity: money(item.quantity),
    owned: money(item.owned),
  };
}
/** Keep object and amount identity for clients that hold a view between frames. */
function retain(previous: unknown, fresh: unknown): unknown {
  if (fresh instanceof BigNumber) return (previous instanceof BigNumber ? previous : new BigNumber()).set(fresh);
  if (!fresh || typeof fresh !== 'object') return fresh;
  if (Array.isArray(fresh)) {
    const items = Array.isArray(previous) ? previous : [];
    items.length = fresh.length;
    for (let i = 0; i < items.length; i++) items[i] = retain(items[i], fresh[i]);
    return items;
  }
  const target = previous && typeof previous === 'object' ? (previous as Record<string, unknown>) : {};
  for (const [key, value] of Object.entries(fresh)) target[key] = retain(target[key], value);
  return target;
}
export function buildEventModel(e: EventEconomy, revision: number, previous?: EventReadModel): EventReadModel {
  cursor = 0;
  const r = e.runtime,
    b = r.balance,
    n = e.stagesReached,
    next = e.content.stages[n],
    threshold = next ? new Decimal(next.threshold) : null;
  const purchasesOpen = e.managerPurchasesOpen;
  const quests: Record<QuestLane, EventQuestView | null> = { easy: null, medium: null, hard: null };
  for (const lane of ['easy', 'medium', 'hard'] as const) {
    const q = r.goals.getActiveGoal(lane);
    if (q)
      quests[lane] = {
        id: q.goal.id,
        lane,
        type: q.requirementType,
        subjectId: q.subjectId,
        progress: money(q.progress),
        target: money(q.target, true),
        fraction: fraction(q.progress, q.target),
        claimable: q.claimable,
        reward: {
          boxId: q.goal.reward.crateId,
          boxKind: b.crates.find((c) => c.id === q.goal.reward.crateId)?.displayType ?? null,
          managerId: q.goal.reward.characterId,
        },
      };
  }
  const offer = r.getCurrentTrade();
  const fresh: EventReadModel = {
    revision,
    wallets: {
      eventRings: money(r.cash),
      blueCash: money(r.softCurrency),
      gems: money(r.hardCurrency),
      ringsPerSecond: money(r.getCashPerSecond()),
      inTransit: e.transit.inTransit(amountSlot()),
    },
    score: {
      value: money(r.lifetimeCashEarned),
      stagesReached: n,
      stageCount: e.content.stages.length,
      nextThreshold: threshold ? money(threshold, true) : undefined,
      progress: threshold ? fraction(r.lifetimeCashEarned, threshold) : 1,
    },
    stations: e.stationIds.map((id, slot) => station(e, id, slot)),
    managers: r.getCharacters().map((c) => manager(e, c.id, purchasesOpen)),
    quests,
    questsCompleted: r.goals.completedGoalCount,
    questsToComplete: r.goals.goalsUntilComplete,
    timedBox: r.crates.timedCrateDefinition
      ? {
          ready: r.crates.isTimedCrateReady,
          secondsLeft: r.crates.timedCrateSecondsRemaining,
          intervalSeconds: r.crates.timedCrateIntervalSeconds,
        }
      : null,
    shop: {
      cards: r.cardShop
        .getOffers()
        .map((c) => ({
          assetId: c.assetId,
          rarity: c.rarity,
          currency: c.currency === 'soft' ? 'blue-cash' : 'gems',
          price: money(c.cost, true),
          affordable: (c.currency === 'soft' ? r.softCurrency : r.hardCurrency).gte(c.cost),
        })),
      cardsRefreshSeconds: r.cardShop.secondsRemaining,
      timeForwards: b.timeSkips.map((p) => ({
        id: p.id,
        seconds: p.skipSeconds,
        gems: money(p.purchasePrice, true),
        affordable: r.hardCurrency.gte(p.purchasePrice),
        rings: money(r.previewAutomatedProduction(p.skipSeconds)),
      })),
      storeBoxes: b.storeCrates
        .filter((p) => p.purchaseCurrencyType === 1)
        .map((p) => ({
          id: p.id,
          boxId: p.crateId,
          gems: money(p.purchasePrice, true),
          affordable: r.hardCurrency.gte(p.purchasePrice),
        })),
      blueCashPacks: b.softCurrencyPacks.map((p) => ({
        id: p.id,
        gems: money(p.purchasePrice, true),
        blueCash: money(p.rewardQuantity),
        affordable: r.hardCurrency.gte(p.purchasePrice),
      })),
      blueCashAd: { secondsLeft: e.blueAdLeft, reward: money(e.videos.blueCashReward), lock: e.videos.blueCashLock },
    },
    trade: {
      offer: offer ? { id: offer.id, takes: side(r, offer.takes), gives: side(r, offer.gives), affordable: offer.canAfford } : null,
      secondsToNext: r.trades.secondsUntilNextOffer,
    },
    adBoost: { multiplier: e.boostMultiplier, secondsPerAd: e.boostDuration, secondsLeft: e.boostLeft },
  };
  return retain(previous, fresh) as EventReadModel;
}
