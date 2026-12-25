import BigNumber from "./LteBigNumber";
import type { CharacterProgress } from "./ManagerUpgradeRuntime";
import type { LteBalance } from "./types";

export interface CurrencyCollectorLevel {
  level: number;
  amount: string;
  intervalSeconds: number;
}
export interface CurrencyCollectorState extends CurrencyCollectorLevel {
  characterId: string;
  remainingSeconds: number;
  claimable: boolean;
}
export interface CurrencyCollectorSnapshot {
  characterId: string;
  remainingSeconds: number;
}
interface CollectorHost {
  getCharacterProgress(id: string): Readonly<CharacterProgress>;
  collectSoftCurrency(amount: BigNumber.Value): void;
  recordGoalEvent(event: { type: "repeater-collected"; repeaterId: string }): void;
}

/** A manual reward that holds one ready claim. Offline time never stacks claims. */
export class CurrencyCollectorRuntime {
  private readonly definitions = new Map<string, readonly CurrencyCollectorLevel[]>();
  private readonly remaining = new Map<string, number>();

  constructor(balance: LteBalance, private readonly host: CollectorHost) {
    for (const character of balance.characters) {
      if (!character.currencyCollector) continue;
      const levels = character.currencyCollector.levels;
      if (character.kind !== "repeater" || levels.length !== character.cardBonuses.length) {
        throw new Error(`Currency collector '${character.id}' needs one reward per repeater level.`);
      }
      levels.forEach((row, index) => {
        const amount = new BigNumber(row.amount);
        if (row.level !== index + 1 || !amount.isInteger() || !amount.isGreaterThan(0)
          || !Number.isFinite(row.intervalSeconds) || row.intervalSeconds <= 0) {
          throw new Error(`Currency collector '${character.id}' has invalid level ${index + 1}.`);
        }
      });
      this.definitions.set(character.id, levels);
    }
  }

  getStates(): CurrencyCollectorState[] {
    return [...this.definitions.keys()].map((id) => this.getState(id)!);
  }

  getState(characterId: string): CurrencyCollectorState | null {
    const levels = this.definitions.get(characterId);
    if (!levels) return null;
    const progress = this.host.getCharacterProgress(characterId);
    const row = levels[Math.max(1, progress.level) - 1]!;
    const remainingSeconds = this.remaining.get(characterId) ?? row.intervalSeconds;
    return { ...row, characterId, remainingSeconds, claimable: progress.owned && remainingSeconds === 0 };
  }

  tick(seconds: number): boolean {
    let changed = false;
    for (const id of this.definitions.keys()) {
      if (!this.host.getCharacterProgress(id).owned) continue;
      const state = this.getState(id)!;
      const next = Math.max(0, state.remainingSeconds - seconds);
      this.remaining.set(id, next);
      changed ||= Math.ceil(next) !== Math.ceil(state.remainingSeconds);
    }
    return changed;
  }

  claim(id: string): BigNumber | null {
    const state = this.getState(id);
    if (!state?.claimable) return null;
    this.remaining.set(id, state.intervalSeconds);
    const reward = new BigNumber(state.amount);
    this.host.collectSoftCurrency(reward);
    this.host.recordGoalEvent({ type: "repeater-collected", repeaterId: id });
    return reward;
  }

  reset(): void {
    this.remaining.clear();
    for (const [id, levels] of this.definitions) this.remaining.set(id, levels[0]!.intervalSeconds);
  }

  snapshot(): CurrencyCollectorSnapshot[] {
    return this.getStates().map(({ characterId, remainingSeconds }) => ({ characterId, remainingSeconds }));
  }

  restore(rows: readonly CurrencyCollectorSnapshot[] | undefined, elapsedSeconds: number): void {
    this.reset();
    if (rows !== undefined) {
      const ids = new Set<string>();
      for (const row of rows) {
        if (!this.definitions.has(row.characterId) || ids.has(row.characterId)
          || !Number.isFinite(row.remainingSeconds) || row.remainingSeconds < 0
          || row.remainingSeconds > Math.max(...this.definitions.get(row.characterId)!.map((level) => level.intervalSeconds))) {
          throw new Error("Invalid currency collector save.");
        }
        ids.add(row.characterId);
        this.remaining.set(row.characterId, row.remainingSeconds);
      }
      if (ids.size !== this.definitions.size) throw new Error("Currency collector save is incomplete.");
    }
    this.tick(elapsedSeconds);
  }
}
