import BigNumber from "./LteBigNumber";
import type { CardShopHost } from "./CardShopRuntime";
import type { GoalRuntimeEvent } from "./GoalRuntime";
import type { TradeHost } from "./TradeRuntime";
import type { LteCardShopCurrency } from "./types";

const ONE = new BigNumber(1);

export interface RuntimeCommerceBindings {
  isCardEligible(id: string): boolean;
  getCardCount(id: string): BigNumber;
  getHardCurrency(): BigNumber;
  getSoftCurrency(): BigNumber;
  setHardCurrency(value: BigNumber): void;
  setSoftCurrency(value: BigNumber): void;
  spendCards(id: string, amount: BigNumber): boolean;
  grantCards(id: string, amount: BigNumber): void;
  recordGoal(event: GoalRuntimeEvent): void;
}

export function createRuntimeCommerceHosts(bindings: RuntimeCommerceBindings): {
  cardShop: CardShopHost;
  trades: TradeHost;
} {
  return {
    cardShop: {
      isCardEligible: bindings.isCardEligible,
      getCurrency: (currency) => getCurrency(bindings, currency),
      spendCurrency: (currency, amount) => {
        setCurrency(bindings, currency, getCurrency(bindings, currency).minus(amount));
      },
      grantCard: (id) => bindings.grantCards(id, ONE),
      recordPurchase: (currency, amount) => {
        recordCurrencySpent(bindings, currency, amount);
        bindings.recordGoal({ type: "cards-collected", amount: ONE });
      },
    },
    trades: {
      isCardEligible: bindings.isCardEligible,
      getCardCount: bindings.getCardCount,
      getHardCurrency: bindings.getHardCurrency,
      getSoftCurrency: bindings.getSoftCurrency,
      spendCards: bindings.spendCards,
      spendHardCurrency: (amount) => spendCurrency(bindings, "hard", amount),
      spendSoftCurrency: (amount) => spendCurrency(bindings, "soft", amount),
      grantCards: bindings.grantCards,
      grantSoftCurrency: (amount) => {
        bindings.setSoftCurrency(bindings.getSoftCurrency().plus(amount));
        bindings.recordGoal({ type: "soft-currency-collected", amount });
      },
      recordCompletion: (cardsReceived) => {
        bindings.recordGoal({ type: "trade-completed" });
        if (cardsReceived.isGreaterThan(0)) {
          bindings.recordGoal({ type: "cards-collected", amount: cardsReceived });
        }
      },
    },
  };
}

function spendCurrency(
  bindings: RuntimeCommerceBindings,
  currency: LteCardShopCurrency,
  amount: BigNumber,
): boolean {
  const owned = getCurrency(bindings, currency);
  if (owned.isLessThan(amount)) return false;
  setCurrency(bindings, currency, owned.minus(amount));
  recordCurrencySpent(bindings, currency, amount);
  return true;
}

function getCurrency(
  bindings: RuntimeCommerceBindings,
  currency: LteCardShopCurrency,
): BigNumber {
  return currency === "soft" ? bindings.getSoftCurrency() : bindings.getHardCurrency();
}

function setCurrency(
  bindings: RuntimeCommerceBindings,
  currency: LteCardShopCurrency,
  value: BigNumber,
): void {
  if (currency === "soft") bindings.setSoftCurrency(value);
  else bindings.setHardCurrency(value);
}

function recordCurrencySpent(
  bindings: RuntimeCommerceBindings,
  currency: LteCardShopCurrency,
  amount: BigNumber,
): void {
  bindings.recordGoal({
    type: currency === "soft" ? "soft-currency-spent" : "hard-currency-spent",
    amount,
  });
}
