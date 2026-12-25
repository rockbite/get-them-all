import { BigNumber } from '../../src/game-data/BigNumber';
import {
  grantCards, levelManager, managerCard, managerRoster, venueCards,
  type ManagerAccount,
} from '../../src/game/managers/ManagerEconomy';
import { rewardPayload, type AwardAccount } from '../../src/game/rewards/RewardPayload';
import type { RewardItem } from '../../src/game/rewards/RewardItem';

const copy = (value: BigNumber) => new BigNumber().set(value);

/** Runtime upgrade prices and card requirements depend only on rarity and level. */
const steps = new Map(managerRoster.map(manager => {
  const account: ManagerAccount = { cash: new BigNumber(), managers: {} };
  const levels: ({ requiredCards: number; cashCost: BigNumber } | undefined)[] = [undefined];
  if (!manager.eventExclusive) {
    const cap = managerCard(account, manager.id).maxLevel;
    for (let level = 1; level < cap; level++) {
      account.managers[manager.id] = { level, cards: 0 };
      const { requiredCards, cashCost } = managerCard(account, manager.id);
      levels[level] = { requiredCards, cashCost };
    }
  }
  return [manager.id, levels] as const;
}));

/** Mulberry32. Every random draw passes through the game's own box rules. */
export function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let word = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    word = (word + Math.imul(word ^ (word >>> 7), 61 | word)) ^ word;
    return ((word ^ (word >>> 14)) >>> 0) / 4294967296;
  };
}

export class ManagerLedger {
  readonly account: AwardAccount = { cash: new BigNumber(), gems: new BigNumber(), managers: {} };
  private readonly earned = new BigNumber();
  private readonly spent = new BigNumber();
  private readonly sources: Record<string, BigNumber> = {};
  private readonly random: () => number;
  private paidUpgrades = 0;
  private eventLevels = 0;

  constructor(seed: number) { this.random = seededRandom(seed); }

  private record(amount: BigNumber, source: string) {
    if (amount.compareTo(BigNumber.ZERO) === 0) return;
    this.earned.add(amount).round();
    (this.sources[source] ??= new BigNumber()).add(amount).round();
  }

  creditCash(amount: BigNumber, source: string) {
    this.account.cash.add(amount).round();
    this.record(amount, source);
  }

  /** Fresh-account scripted gifts, seeded first-city cards, and ordinary free small boxes. */
  venue(city: number, index: number) {
    const cards = venueCards(city, index, this.random);
    for (const id of cards) {
      const refund = grantCards(this.account, id, 1);
      if (refund) this.record(refund, 'Cap conversion');
    }
    return cards;
  }

  award(item: RewardItem, city: number, clearedVenues: number, source: string) {
    const grant = rewardPayload(item).grant;
    if (!grant) throw new Error('Unsupported campaign award: ' + JSON.stringify(item));
    const before = copy(this.account.cash);
    const applied = grant(this.account, { city, clearedVenues }, this.random);
    if (applied.kind === 'event-manager-level') this.eventLevels++;
    this.record(copy(this.account.cash).sub(before).round(), item.kind === 'cash' ? source : 'Cap conversion');
    return applied;
  }

  /** Buy the cheapest next card-ready level. Roster order breaks equal-price ties. */
  settle() {
    for (;;) {
      let cheapest: { id: string; cost: BigNumber } | undefined;
      for (const [id, levels] of steps) {
        const manager = this.account.managers[id];
        const next = manager && levels[manager.level];
        if (!next || manager.cards < next.requiredCards) continue;
        if (!cheapest || next.cashCost.lessThen(cheapest.cost)) cheapest = { id, cost: next.cashCost };
      }
      if (!cheapest || this.account.cash.lessThen(cheapest.cost)) return;
      const expectedWallet = copy(this.account.cash).sub(cheapest.cost).round();
      if (!levelManager(this.account, cheapest.id)) throw new Error('Runtime rejected an affordable upgrade');
      this.spent.add(cheapest.cost).round();
      this.record(copy(this.account.cash).sub(expectedWallet).round(), 'Cap conversion');
      this.paidUpgrades++;
    }
  }

  /** Price all remaining levels the already-held cards can buy, including chained upgrades. */
  snapshot() {
    let blockedUpgrades = 0, blockedManagers = 0;
    const demand = copy(this.spent);
    for (const [id, manager] of Object.entries(this.account.managers)) {
      const levels = steps.get(id)!;
      let cards = manager.cards;
      for (let level = manager.level; level < levels.length; level++) {
        const next = levels[level]!;
        if (cards < next.requiredCards) break;
        if (level === manager.level) blockedManagers++;
        cards -= next.requiredCards;
        demand.add(next.cashCost).round();
        blockedUpgrades++;
      }
    }
    const net = copy(this.earned).sub(demand).round();
    const gap = net.lessThen(BigNumber.ZERO) ? copy(net).negate() : new BigNumber();
    return {
      earned: copy(this.earned), spent: copy(this.spent), demand, wallet: copy(this.account.cash), gap, net,
      paidUpgrades: this.paidUpgrades, possibleUpgrades: this.paidUpgrades + blockedUpgrades,
      blockedUpgrades, blockedManagers, recruited: Object.keys(this.account.managers).length, eventLevels: this.eventLevels,
      sources: Object.fromEntries(Object.entries(this.sources).map(([key, value]) => [key, copy(value)])),
    };
  }
}
