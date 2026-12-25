import { managerRarities } from '../../game/managers/ManagerRarity';
import type { LteRuntime, TradeOffer } from '../../../vendor/lte-runner/src/runtime';
import { BigNumber } from '../../game-data/BigNumber';
import managers from '../../game/data/managers.json';
import { cashPacks, upgradeCashQuote } from '../../game/economy/upgradeCashQuote';
import { Decimal, type Exact } from './EventAmounts';

const zero = new Decimal(0);
const missing = (required: Exact, available: Exact) => Decimal.maximum(0, required.minus(available));
const rarityFees = managerRarities.map(tier => new Decimal(managers.rarities[tier].gemsPerMissingCard));
interface CashLot { cash: Exact; gems: Exact }
const noCash: CashLot = { cash: zero, gems: zero };

/** Old pinned shelves can have different exchange rates. Apply the pin's original small-pack
 * prorating rule, then compare its actual larger packs (including a final overfilled pack). */
function archivedCashQuote(need: Exact, anchor: CashLot, volume: CashLot[]): CashLot {
  const rate = anchor.gems.div(anchor.cash);
  function price(remainder: Exact, index: number): CashLot {
    if (remainder.lte(0)) return noCash;
    const gems = remainder.times(rate).integerValue(Decimal.ROUND_UP);
    let best = { gems, cash: gems.times(anchor.cash).div(anchor.gems).integerValue(Decimal.ROUND_DOWN) };
    const pack = volume[index];
    if (!pack) return best;
    const next = volume[index + 1] ?? anchor;
    // Lower-volume alternatives cannot beat their best remaining cash-per-gem rate.
    for (let count = remainder.div(pack.cash).integerValue(Decimal.ROUND_UP); count.gte(0); count = count.minus(1)) {
      const boughtCash = pack.cash.times(count), boughtGems = pack.gems.times(count);
      const left = missing(remainder, boughtCash);
      if (boughtGems.plus(left.times(next.gems).div(next.cash)).gt(best.gems) && left.gt(0)) break;
      const tail = price(left, index + 1);
      const candidate = { cash: boughtCash.plus(tail.cash), gems: boughtGems.plus(tail.gems) };
      if (candidate.gems.lt(best.gems) || (candidate.gems.eq(best.gems) && candidate.cash.gt(best.cash))) best = candidate;
    }
    return best;
  }
  return price(need, 0);
}

function cashShelf(r: LteRuntime) {
  const packs = r.balance.softCurrencyPacks.filter(p => p.purchaseCurrencyType === 1)
    .map(p => ({ cash: new Decimal(p.rewardQuantity), gems: new Decimal(p.purchasePrice) }))
    .filter(p => p.cash.gt(0) && p.gems.gt(0))
    .sort((a, b) => a.cash.comparedTo(b.cash)!);
  const matches = (lot: CashLot, id: keyof typeof cashPacks) =>
    lot.cash.eq(cashPacks[id].cash.toIntegerString()) && lot.gems.eq(cashPacks[id].gems.toIntegerString());
  const standard = packs[0] && matches(packs[0], 'cash-small') &&
    packs.every(p => matches(p, 'cash-small') || matches(p, 'cash-medium') || matches(p, 'cash-large'));
  const caps = { medium: packs.some(p => matches(p, 'cash-medium')), large: packs.some(p => matches(p, 'cash-large')) };
  const volume = packs.slice(1).filter(p => p.gems.times(packs[0].cash).lt(packs[0].gems.times(p.cash)))
    .sort((a, b) => a.gems.times(b.cash).comparedTo(b.gems.times(a.cash))!);
  return (need: Exact): CashLot | null => {
    if (need.lte(0)) return noCash;
    if (!packs.length) return null;
    if (!standard) return archivedCashQuote(need, packs[0], volume);
    // All cash grants are whole units. Round the exact LTE deficit before crossing the wallet bridge.
    const fill = upgradeCashQuote(new BigNumber(need.integerValue(Decimal.ROUND_UP).toFixed()), caps);
    return { cash: new Decimal(fill.cash.toIntegerString()), gems: new Decimal(fill.gems.toIntegerString()) };
  };
}

const shelves = new WeakMap<LteRuntime, ReturnType<typeof cashShelf>>();
interface Route {
  gems: Exact;
  directGems: Exact;
  cashGrant: Exact;
  directCards: number;
  stockCopies: number;
  stockCost: Exact;
  tradeId: string | null;
  tradeCardsSpent: { id: string; quantity: number } | null;
  additionalOwnedBlueCash: Exact;
  surplusCards: number;
  surplusBlueCash: Exact;
}

function prefer(next: Route, best: Route | null): boolean {
  if (!best || !next.gems.eq(best.gems)) return !best || next.gems.lt(best.gems);
  // Preserve unrelated cards and spare cash on a price tie.
  if (!!next.tradeCardsSpent !== !!best.tradeCardsSpent) return !next.tradeCardsSpent;
  if (!next.additionalOwnedBlueCash.eq(best.additionalOwnedBlueCash)) return next.additionalOwnedBlueCash.lt(best.additionalOwnedBlueCash);
  if (next.surplusCards !== best.surplusCards) return next.surplusCards > best.surplusCards;
  return next.surplusBlueCash.gt(best.surplusBlueCash);
}

function matchingTrade(r: LteRuntime, id: string) {
  const trade = r.getCurrentTrade();
  if (!trade || trade.gives.currencyType !== -1 || trade.gives.assetId !== id) return null;
  if (trade.takes.currencyType === -1 && trade.takes.owned.lt(trade.takes.quantity)) return null;
  return trade;
}

type ManagerOffer = Route & {routeKey: string; level: number; cards: number; cash: Exact};
const previews = new WeakMap<LteRuntime, Map<string, { key: string; offer: ManagerOffer | null }>>();

/** Screen refreshes frequently include new ring income but identical card and cash balances.
 * Only the projection reuses its quote. Purchase confirmation always recomputes from the runner. */
export function managerOffer(r: LteRuntime, id: string, reusePreview = false): ManagerOffer | null {
  const character = r.characterById.get(id);
  if (!character) return null;
  const status = r.getManagerUpgradeStatus(id);
  if (status.blockedBy !== 'cards' && status.blockedBy !== 'soft-currency') return null;
  const fee = rarityFees[character.rarity];
  if (!fee) return null;
  const cards = missing(status.cardsRequired!, status.cardsOwned).toNumber();
  const cash = missing(status.softCurrencyRequired!, r.softCurrency);
  const spareCash = missing(r.softCurrency, status.softCurrencyRequired!);
  let quoteCash = shelves.get(r);
  if (!quoteCash) { quoteCash = cashShelf(r); shelves.set(r, quoteCash); }
  const trade = cards ? matchingTrade(r, id) : null;
  let cache: Map<string, { key: string; offer: ManagerOffer | null }> | undefined;
  let key = '';
  if (reusePreview) {
    cache = previews.get(r);
    if (!cache) { cache = new Map(); previews.set(r, cache); }
    key = JSON.stringify([status.currentLevel, cards, status.softCurrencyRequired!.toFixed(),
      r.softCurrency.toFixed(), r.cardShop.purchasesInCurrentRotation(id), trade?.id]);
    const previous = cache.get(id);
    if (previous?.key === key) return previous.offer;
  }
  const stock = r.cardShop.quoteCopies(id, cards);
  const alternatives: (TradeOffer | null)[] = trade ? [null, trade] : [null];
  let best: Route | null = null;

  for (const exchange of alternatives) {
    const input = exchange?.takes;
    const ownCardInput = input?.currencyType === -1 && input.assetId === id ? input.quantity : zero;
    const gained = (exchange?.gives.quantity ?? zero).minus(ownCardInput).toNumber();
    if (exchange && gained <= 0) continue;
    const remaining = Math.max(0, cards - gained);
    const tradeCash = input?.currencyType === 3 ? input.quantity : zero;
    const tradeGems = input?.currencyType === 1 ? input.quantity : zero;
    let stockCost = zero;
    for (let copies = 0; copies <= Math.min(remaining, stock.length); copies++) {
      if (copies) stockCost = stockCost.plus(stock[copies - 1].cost);
      const cashSpend = stock[0]?.currency === 'soft' ? tradeCash.plus(stockCost) : tradeCash;
      const stockGems = stock[0]?.currency === 'hard' ? stockCost : zero;
      const need = missing(status.softCurrencyRequired!.plus(cashSpend), r.softCurrency);
      const fill = quoteCash(need);
      if (!fill) continue;
      const directCards = remaining - copies;
      const directGems = fee.times(directCards).plus(fill.gems);
      const route: Route = {
        gems: directGems.plus(tradeGems).plus(stockGems), directGems, cashGrant: fill.cash,
        directCards, stockCopies: copies, stockCost, tradeId: exchange?.id ?? null,
        tradeCardsSpent: input?.currencyType === -1 ? { id: input.assetId, quantity: input.quantity.toNumber() } : null,
        additionalOwnedBlueCash: Decimal.minimum(spareCash, cashSpend),
        surplusCards: Math.max(0, gained - cards), surplusBlueCash: fill.cash.minus(need),
      };
      if (prefer(route, best)) best = route;
    }
  }
  if (!best) {
    cache?.set(id, { key, offer: null });
    return null;
  }
  // An equally priced fresh quote can still consume a different trade, stock row or spare inventory.
  const routeKey = JSON.stringify([best.tradeId, best.tradeCardsSpent, best.stockCopies,
    best.stockCopies ? [stock[0].currency, stock[0].numberPurchased, best.stockCost.toFixed()] : null,
    best.directCards, best.directGems.toFixed(), best.cashGrant.toFixed(), best.additionalOwnedBlueCash.toFixed(),
    best.surplusBlueCash.toFixed(), best.surplusCards]);
  const offer = { ...best, routeKey, level: status.currentLevel, cards, cash };
  cache?.set(id, { key, offer });
  return offer;
}
