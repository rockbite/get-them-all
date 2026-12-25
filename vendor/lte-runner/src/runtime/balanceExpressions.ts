import BigNumber from "./LteBigNumber";
import {
  compileRawhide,
  type CompiledRawhideExpression,
  type RawhideVariables,
} from "./rawhide";
import type { LteBalance } from "./types";

export class LteBalanceExpressions {
  private readonly cache = new Map<string, CompiledRawhideExpression>();

  constructor(balance: LteBalance) {
    for (const business of balance.businesses) {
      this.compiled(business.active.autoCollectCost);
      for (const breakpoint of business.active.breakpoints) {
        for (const modifier of breakpoint.modifiers) this.compiled(modifier.expression);
      }
    }
    for (const goal of balance.goals) {
      if (goal.reward.amount) this.compiled(goal.reward.amount);
    }
    for (const crate of balance.crates) {
      if (crate.minimumIdleCurrencyReward) this.compiled(crate.minimumIdleCurrencyReward);
      if (crate.maximumIdleCurrencyReward) this.compiled(crate.maximumIdleCurrencyReward);
      for (const item of crate.contents) {
        if (item.quantityMin) this.compiled(item.quantityMin);
        if (item.quantityMax) this.compiled(item.quantityMax);
        if (item.weight) this.compiled(item.weight);
      }
    }
    for (const cost of balance.settings.cardShop.costs) this.compiled(cost.expression);
    this.compiled(balance.monetization.adBonus.modifier.expression);
  }

  evaluate(source: string, variables: RawhideVariables): BigNumber {
    return this.compiled(source).evaluate(variables);
  }

  private compiled(source: string): CompiledRawhideExpression {
    let expression = this.cache.get(source);
    if (!expression) {
      expression = compileRawhide(`balance:${this.cache.size}`, source);
      this.cache.set(source, expression);
    }
    return expression;
  }
}
