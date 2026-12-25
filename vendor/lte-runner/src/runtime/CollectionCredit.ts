import BigNumber from './LteBigNumber';
import type { GoalRuntime } from './GoalRuntime';
import { nonNegativeDecimal } from './runtimeValues';

export type CollectionSink = (amount: BigNumber, businessId: string, collections: BigNumber.Value) => void;
interface CreditHost {
  cash: BigNumber;
  lifetimeCashEarned: BigNumber;
  readonly goals: GoalRuntime;
}

export function recordCollection(
  host: CreditHost,
  sink: CollectionSink | null,
  amount: BigNumber,
  businessId: string,
  collections: BigNumber.Value,
): void {
  if (sink) sink(amount, businessId, collections);
  else {
    host.cash = host.cash.plus(amount);
    host.lifetimeCashEarned = host.lifetimeCashEarned.plus(amount);
  }
  host.goals.record({
    type: 'idle-currency-collected',
    amount: sink ? 0 : amount,
    balanceAfter: host.cash,
    businessId,
    collections,
  });
}

export function creditCollection(host: CreditHost, requested: BigNumber.Value): BigNumber {
  const amount = nonNegativeDecimal(requested, 'admission');
  if (!amount.isZero()) {
    host.cash = host.cash.plus(amount);
    host.lifetimeCashEarned = host.lifetimeCashEarned.plus(amount);
    host.goals.record({ type: 'idle-currency-collected', amount, balanceAfter: host.cash });
  }
  return amount;
}
