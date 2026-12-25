import type { CrateReward } from "./CrateRuntime";

/** Groups independently rolled fragments while preserving their source payloads. */
export function combineCrateRewards(rewards: readonly CrateReward[]): CrateReward[] {
  const out: CrateReward[] = [];
  const indexByKey = new Map<string, number>();
  for (const reward of rewards) {
    const key = rewardKey(reward);
    const existingIndex = indexByKey.get(key);
    if (existingIndex === undefined) {
      indexByKey.set(key, out.length);
      out.push(reward);
      continue;
    }
    const existing = out[existingIndex];
    if (!existing || existing.kind !== reward.kind) {
      throw new Error(`LTE crate duplicate reward '${key}' could not be combined.`);
    }
    out[existingIndex] = {
      ...existing,
      quantity: existing.quantity.plus(reward.quantity),
      sourceItemIds: [...existing.sourceItemIds, ...reward.sourceItemIds],
    } as CrateReward;
  }
  return out;
}

function rewardKey(reward: CrateReward): string {
  if (reward.kind === "card") return `card:${reward.cardKind}:${reward.assetId}`;
  if (reward.kind === "character") return `character:${reward.characterId}`;
  return reward.kind;
}
