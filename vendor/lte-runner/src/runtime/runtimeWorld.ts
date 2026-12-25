import type BigNumber from "./LteBigNumber";
import type { CrateWorldState } from "./CrateRuntime";
import type { GoalWorldState } from "./GoalRuntime";
import type { LteBalance } from "./types";

export interface RuntimeBusinessProgress {
  readonly id: string;
  level: number;
  cardLevel: number;
  automated: boolean;
  running: boolean;
  cycleElapsedSeconds: number;
}

export interface RuntimeCharacterProgress {
  readonly id: string;
  owned: boolean;
  level: number;
}

export function resetRuntimeProgress(
  balance: LteBalance,
  businesses: Map<string, RuntimeBusinessProgress>,
  characters: Map<string, RuntimeCharacterProgress>,
): void {
  businesses.clear();
  characters.clear();
  for (const business of balance.businesses) {
    businesses.set(business.id, {
      id: business.id,
      level: business.purchasedByDefault ? 1 : 0,
      cardLevel: 1,
      automated: false,
      running: business.purchasedByDefault,
      cycleElapsedSeconds: 0,
    });
  }
  for (const character of balance.characters) {
    characters.set(character.id, {
      id: character.id,
      owned: character.ownedByDefault,
      level: character.ownedByDefault ? 1 : 0,
    });
  }
}

export function createGoalWorldState(
  balance: LteBalance,
  idleCurrency: BigNumber,
  cashPerSecond: BigNumber,
  businesses: ReadonlyMap<string, RuntimeBusinessProgress>,
  characters: ReadonlyMap<string, RuntimeCharacterProgress>,
): GoalWorldState {
  return {
    idleCurrency,
    cashPerSecond,
    businesses: balance.businesses.map((business) => {
      const progress = requiredProgress(businesses, business.id, "business");
      return {
        id: business.id,
        level: progress.level,
        cardLevel: progress.cardLevel,
        automated: progress.automated,
      };
    }),
    characters: balance.characters.map((character) => {
      const progress = requiredProgress(characters, character.id, "character");
      return { id: character.id, owned: progress.owned, level: progress.level };
    }),
  };
}

export function createCrateWorldState(
  balance: LteBalance,
  cashPerSecond: BigNumber,
  businesses: ReadonlyMap<string, RuntimeBusinessProgress>,
  characters: ReadonlyMap<string, RuntimeCharacterProgress>,
): CrateWorldState {
  return {
    cashPerSecond,
    businesses: balance.businesses.map((business) => {
      const progress = requiredProgress(businesses, business.id, "business");
      return { id: business.id, level: progress.level };
    }),
    characters: balance.characters.map((character) => {
      const progress = requiredProgress(characters, character.id, "character");
      return { id: character.id, owned: progress.owned };
    }),
  };
}

function requiredProgress<T>(
  rows: ReadonlyMap<string, T>,
  id: string,
  kind: "business" | "character",
): T {
  const progress = rows.get(id);
  if (!progress) throw new Error(`Missing LTE progress for ${kind} '${id}'.`);
  return progress;
}
