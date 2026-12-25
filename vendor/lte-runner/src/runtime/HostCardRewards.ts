import BigNumber from "./LteBigNumber";
import type { CrateRewardApplier } from "./crateRewards";
import type { LteRuntime } from "./LteRuntime";
export function grantHostCards(host: LteRuntime, cards: CrateRewardApplier, id: string, amount: number | string): void {
  if (typeof amount === "number" ? !Number.isSafeInteger(amount) || amount <= 0 : !/^[1-9]\d*$/.test(amount)) throw new Error("Invalid card grant.");
  if (!host.businessById.has(id) && !host.characterById.has(id)) throw new Error("Unknown card.");
  cards.grantCards(id, new BigNumber(amount));
  host.recordGoalEvent({ type: "cards-collected", amount: new BigNumber(amount) });
}
export function exchangeHostCards(host: LteRuntime, cards: CrateRewardApplier, from: string, to: string, amount: number): boolean {
  if (!Number.isSafeInteger(amount) || amount <= 0) return false;
  if (from === to || !host.characterById.has(from) || !host.characterById.has(to)) return false;
  if (!cards.spendCards(from, new BigNumber(amount))) return false;
  grantHostCards(host, cards, to, amount);
  return true;
}
