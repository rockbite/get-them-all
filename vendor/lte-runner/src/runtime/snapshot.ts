import BigNumber from "./LteBigNumber";
import type { CurrencyCollectorSnapshot } from "./CurrencyCollectorRuntime";
import type {
  CrateRuntimeSnapshot,
  CrateRuntimeSnapshotSource,
} from "./CrateRuntime";
import type {
  CardInventorySnapshot,
  CardInventorySnapshotSource,
} from "./crateRewards";
import type {
  CardShopSnapshot,
  CardShopSnapshotSource,
} from "./CardShopRuntime";
import type {
  TradeRuntimeSnapshot,
  TradeRuntimeSnapshotSource,
} from "./TradeRuntime";
import {
  createGoalRuntimeSnapshot,
  type GoalRuntimeSnapshot,
  type GoalRuntimeSnapshotSource,
} from "./goalSnapshot";
import {
  nonNegativeDecimal,
  uniqueSnapshotRows,
} from "./runtimeValues";
import type { LteBalance } from "./types";

interface LteRuntimeSnapshotBase {
  balanceId: string;
  cash: string;
  softCurrency: string;
  hardCurrency: string;
  lifetimeCashEarned: string;
  adBoostEnabled: boolean;
  timeScale: number;
  paused: boolean;
  businesses: BusinessSnapshot[];
  characters: CharacterSnapshot[];
}

export interface LegacyLteRuntimeSnapshot extends LteRuntimeSnapshotBase {
  version: 1;
  goals?: GoalRuntimeSnapshot;
}

export interface PreviousLteRuntimeSnapshot extends LteRuntimeSnapshotBase {
  version: 2;
  savedAtMs: number;
  goals: GoalRuntimeSnapshot;
  crates: CrateRuntimeSnapshot;
  cardInventory: CardInventorySnapshot;
}

export interface CardShopLteRuntimeSnapshot extends LteRuntimeSnapshotBase {
  version: 3;
  savedAtMs: number;
  goals: GoalRuntimeSnapshot;
  crates: CrateRuntimeSnapshot;
  cardInventory: CardInventorySnapshot;
  cardShop: CardShopSnapshot;
}

export interface CompleteLteRuntimeSnapshot extends LteRuntimeSnapshotBase {
  version: 4;
  savedAtMs: number;
  goals: GoalRuntimeSnapshot;
  crates: CrateRuntimeSnapshot;
  cardInventory: CardInventorySnapshot;
  cardShop: CardShopSnapshot;
  trades: TradeRuntimeSnapshot;
  collectors?: CurrencyCollectorSnapshot[];
}

export type LteRuntimeSnapshot =
  | LegacyLteRuntimeSnapshot
  | PreviousLteRuntimeSnapshot
  | CardShopLteRuntimeSnapshot
  | CompleteLteRuntimeSnapshot;

export interface BusinessSnapshot {
  id: string;
  level: number;
  cardLevel: number;
  automated: boolean;
  running: boolean;
  cycleElapsedSeconds: number;
  preciseCycleElapsedSeconds?: string;
}

export interface CharacterSnapshot {
  id: string;
  owned: boolean;
  level: number;
}

export interface LteRuntimeSnapshotSource {
  balanceId: string;
  cash: BigNumber;
  softCurrency: BigNumber;
  hardCurrency: BigNumber;
  lifetimeCashEarned: BigNumber;
  adBoostEnabled: boolean;
  timeScale: number;
  paused: boolean;
  businesses: BusinessSnapshot[];
  characters: CharacterSnapshot[];
  goals: GoalRuntimeSnapshotSource;
  crates: CrateRuntimeSnapshotSource;
  cardInventory: CardInventorySnapshotSource;
  cardShop: CardShopSnapshotSource;
  trades: TradeRuntimeSnapshotSource;
  collectors: CurrencyCollectorSnapshot[];
}

export interface RestoredLteRuntimeState {
  cash: BigNumber;
  softCurrency: BigNumber;
  hardCurrency: BigNumber;
  lifetimeCashEarned: BigNumber;
  adBoostEnabled: boolean;
  timeScale: number;
  paused: boolean;
  businesses: BusinessSnapshot[];
  characters: CharacterSnapshot[];
  goals?: GoalRuntimeSnapshot;
  crates?: CrateRuntimeSnapshot;
  cardInventory?: CardInventorySnapshot;
  cardShop?: CardShopSnapshot;
  trades?: TradeRuntimeSnapshot;
  collectors?: CurrencyCollectorSnapshot[];
  elapsedEventSeconds: number;
}

export function createLteRuntimeSnapshot(
  source: LteRuntimeSnapshotSource,
  savedAtMs = Date.now(),
): CompleteLteRuntimeSnapshot {
  if (!Number.isSafeInteger(savedAtMs) || savedAtMs < 0) {
    throw new Error("LTE save timestamp must be a non-negative safe integer.");
  }
  return {
    version: 4,
    savedAtMs,
    balanceId: source.balanceId,
    cash: source.cash.toFixed(),
    softCurrency: source.softCurrency.toFixed(),
    hardCurrency: source.hardCurrency.toFixed(),
    lifetimeCashEarned: source.lifetimeCashEarned.toFixed(),
    adBoostEnabled: source.adBoostEnabled,
    timeScale: source.timeScale,
    paused: source.paused,
    businesses: source.businesses,
    characters: source.characters,
    goals: createGoalRuntimeSnapshot(source.goals),
    crates: source.crates.snapshot(),
    cardInventory: source.cardInventory.snapshot(),
    cardShop: source.cardShop.snapshot(),
    trades: source.trades.snapshot(),
    ...(source.collectors.length > 0 ? { collectors: source.collectors } : {}),
  };
}

export function restoreLteRuntimeSnapshot(
  balance: LteBalance,
  snapshot: LteRuntimeSnapshot,
  nowMs = Date.now(),
): RestoredLteRuntimeState {
  if (
    (
      snapshot.version !== 1
      && snapshot.version !== 2
      && snapshot.version !== 3
      && snapshot.version !== 4
    )
    || snapshot.balanceId !== balance.id
  ) {
    throw new Error(`Save does not belong to LTE balance '${balance.id}'.`);
  }
  if (!Number.isFinite(snapshot.timeScale) || snapshot.timeScale <= 0 || snapshot.timeScale > 1000) {
    throw new Error("Save has invalid LTE time scale.");
  }
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
    throw new Error("LTE restore timestamp must be a non-negative safe integer.");
  }

  let elapsedEventSeconds = 0;
  if (snapshot.version !== 1) {
    if (!Number.isSafeInteger(snapshot.savedAtMs) || snapshot.savedAtMs < 0) {
      throw new Error("Save has an invalid LTE timestamp.");
    }
    if (!snapshot.paused) {
      elapsedEventSeconds = Math.max(0, nowMs - snapshot.savedAtMs) / 1000 * snapshot.timeScale;
    }
  }

  const businesses = uniqueSnapshotRows(snapshot.businesses, "business save rows");
  const characters = uniqueSnapshotRows(snapshot.characters, "character save rows");
  const restoredBusinesses: BusinessSnapshot[] = [];
  const restoredCharacters: CharacterSnapshot[] = [];

  for (const business of balance.businesses) {
    const saved = businesses.get(business.id);
    if (!saved) throw new Error(`Save is missing business '${business.id}'.`);
    const maxLevel = business.active.breakpoints.at(-1)?.level ?? 3000;
    if (!Number.isInteger(saved.level) || saved.level < 0 || saved.level > maxLevel) {
      throw new Error(`Save has invalid level for business '${business.id}'.`);
    }
    if (!Number.isInteger(saved.cardLevel) || saved.cardLevel < 1 || saved.cardLevel > business.cardBonuses.length) {
      throw new Error(`Save has invalid card level for business '${business.id}'.`);
    }
    if (!Number.isFinite(saved.cycleElapsedSeconds) || saved.cycleElapsedSeconds < 0) {
      throw new Error(`Save has invalid cycle time for business '${business.id}'.`);
    }
    const automated = Boolean(saved.automated);
    restoredBusinesses.push({
      id: business.id,
      level: saved.level,
      cardLevel: saved.cardLevel,
      automated,
      running: Boolean(saved.running) || (
        saved.level > 0 && !automated && saved.cycleElapsedSeconds === 0
      ),
      cycleElapsedSeconds: saved.cycleElapsedSeconds,
      ...(saved.preciseCycleElapsedSeconds === undefined ? {} : {
        preciseCycleElapsedSeconds: nonNegativeDecimal(saved.preciseCycleElapsedSeconds, "precise business cycle").toFixed(),
      }),
    });
  }

  for (const character of balance.characters) {
    const saved = characters.get(character.id);
    if (!saved) throw new Error(`Save is missing character '${character.id}'.`);
    if (!Number.isInteger(saved.level) || saved.level < 0 || saved.level > character.cardBonuses.length) {
      throw new Error(`Save has invalid level for character '${character.id}'.`);
    }
    const owned = Boolean(saved.owned);
    restoredCharacters.push({
      id: character.id,
      owned,
      level: owned ? saved.level : 0,
    });
  }

  return {
    cash: nonNegativeDecimal(snapshot.cash, "save.cash"),
    softCurrency: nonNegativeDecimal(snapshot.softCurrency, "save.softCurrency"),
    hardCurrency: nonNegativeDecimal(snapshot.hardCurrency, "save.hardCurrency"),
    lifetimeCashEarned: nonNegativeDecimal(snapshot.lifetimeCashEarned, "save.lifetimeCashEarned"),
    adBoostEnabled: Boolean(snapshot.adBoostEnabled),
    timeScale: snapshot.timeScale,
    paused: Boolean(snapshot.paused),
    businesses: restoredBusinesses,
    characters: restoredCharacters,
    goals: snapshot.goals,
    crates: snapshot.version !== 1 ? snapshot.crates : undefined,
    cardInventory: snapshot.version !== 1 ? snapshot.cardInventory : undefined,
    cardShop: snapshot.version === 3 || snapshot.version === 4
      ? snapshot.cardShop
      : undefined,
    trades: snapshot.version === 4 ? snapshot.trades : undefined,
    collectors: snapshot.version === 4 ? snapshot.collectors : undefined,
    elapsedEventSeconds,
  };
}
