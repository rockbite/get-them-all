import { BigNumber } from '../../game-data/BigNumber';
import { managers as config, bindBalance } from '../../game-data/balance/runtime';
import { balanceAmount } from '../../game-data/balance/amount';

export type CashPack = keyof typeof config.cashPacks;
interface CashFill { gems: BigNumber; cash: BigNumber }
const readPack = ({ cash, gems }: { cash: string; gems: string }): CashFill =>
  ({ cash: balanceAmount(cash), gems: balanceAmount(gems) });
export const cashPacks = {
  'cash-small': readPack(config.cashPacks['cash-small']),
  'cash-medium': readPack(config.cashPacks['cash-medium']),
  'cash-large': readPack(config.cashPacks['cash-large']),
} satisfies Record<CashPack, CashFill>;
export const cashPackIds = Object.keys(cashPacks) as CashPack[];
const noPacks = { cash: BigNumber.ZERO, gems: BigNumber.ZERO };
const unit = new BigNumber('1');
const cashPerGem = new BigNumber().set(cashPacks['cash-small'].cash).div(cashPacks['cash-small'].gems);

function wholePacks(need: BigNumber, pack: CashFill): CashFill {
  const count = new BigNumber().set(need).div(pack.cash).round();
  const cash = new BigNumber().set(count).mul(pack.cash).round();
  // Compare whole pack quantities directly to avoid flooring a quotient just below an exact integer.
  if (need.lessThen(cash)) {
    count.sub(unit).round();
    cash.sub(pack.cash).round();
  }
  return { cash, gems: count.mul(pack.gems).round() };
}

function cheaper(a: CashFill, b: CashFill): CashFill {
  if (a.gems.lessThen(b.gems)) return a;
  if (b.gems.lessThen(a.gems)) return b;
  return a.cash.lessThen(b.cash) ? b : a;
}

function combine(a: CashFill, b: CashFill): CashFill {
  return { gems: new BigNumber().set(a.gems).add(b.gems).round(), cash: new BigNumber().set(a.cash).add(b.cash).round() };
}

/** Cheapest covering cash purchase for either wallet. Equal prices give the larger fill.
 * Each large pack replaces three medium packs at a discount; a partial gem buys five cash. */
export function upgradeCashQuote(missingCash: BigNumber, tiers = { medium: true, large: true }): CashFill {
  if (!BigNumber.ZERO.lessThen(missingCash)) return { gems: new BigNumber(), cash: new BigNumber() };
  const large = cashPacks['cash-large'], medium = cashPacks['cash-medium'];
  const fullLarge = tiers.large ? wholePacks(missingCash, large) : noPacks;
  const rest = new BigNumber().set(missingCash).sub(fullLarge.cash);
  const fullMedium = tiers.medium ? wholePacks(rest, medium) : noPacks;
  const tail = rest.sub(fullMedium.cash);
  const gems = new BigNumber().set(tail).div(cashPerGem).round();
  const cash = new BigNumber().set(gems).mul(cashPerGem).round();
  const covered = new BigNumber().set(fullLarge.cash).add(fullMedium.cash).add(cash).round();
  if (covered.lessThen(missingCash)) {
    gems.add(unit).round();
    cash.add(cashPerGem).round();
  }
  const partial = { gems, cash };
  const remainder = combine(fullMedium, tiers.medium ? cheaper(partial, medium) : partial);
  return combine(fullLarge, tiers.large ? cheaper(remainder, large) : remainder);
}

bindBalance(() => {
  for (const id of cashPackIds) {
    cashPacks[id].cash.set(balanceAmount(config.cashPacks[id].cash));
    cashPacks[id].gems.set(balanceAmount(config.cashPacks[id].gems));
  }
  cashPerGem.set(cashPacks['cash-small'].cash).div(cashPacks['cash-small'].gems);
});
