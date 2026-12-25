import type { LteBusiness, LteCharacter } from "./types";

interface BusinessCardProgress {
  cardLevel: number;
}

interface BusinessLevelProgress {
  level: number;
  automated: boolean;
  running: boolean;
  cycleElapsedSeconds: number;
  preciseCycleElapsedSeconds?: string;
}

interface CharacterLevelProgress {
  owned: boolean;
  level: number;
}

export function setBusinessCardLevelProgress(
  business: LteBusiness,
  progress: BusinessCardProgress,
  level: number,
): number {
  if (!Number.isInteger(level) || level < 1 || level > business.cardBonuses.length) {
    throw new Error(`Business card '${business.id}' level must be 1-${business.cardBonuses.length}.`);
  }
  const previousLevel = progress.cardLevel;
  progress.cardLevel = level;
  return Math.max(0, level - previousLevel);
}

export function setBusinessLevelProgress(
  businessId: string,
  progress: BusinessLevelProgress,
  level: number,
  maximumLevel: number,
): void {
  if (!Number.isInteger(level) || level < 0 || level > maximumLevel) {
    throw new Error(`Business '${businessId}' level must be 0-${maximumLevel}.`);
  }
  const wasLocked = progress.level === 0;
  progress.level = level;
  if (level === 0) {
    progress.automated = false;
    progress.running = false;
    progress.cycleElapsedSeconds = 0;
    if (progress.preciseCycleElapsedSeconds !== undefined) progress.preciseCycleElapsedSeconds = "0";
  } else if (wasLocked) {
    progress.running = true;
    progress.cycleElapsedSeconds = 0;
    if (progress.preciseCycleElapsedSeconds !== undefined) progress.preciseCycleElapsedSeconds = "0";
  }
}

export function setCharacterLevelProgress(
  character: LteCharacter,
  progress: CharacterLevelProgress,
  owned: boolean,
  level: number,
): number {
  const maximumLevel = character.cardBonuses.length;
  if (!Number.isInteger(level) || level < 0 || level > maximumLevel) {
    throw new Error(`Character '${character.id}' level must be 0-${maximumLevel}.`);
  }
  if (owned && level === 0) {
    throw new Error(`Owned character '${character.id}' must be at least level 1.`);
  }
  const previousUpgradeLevel = progress.owned ? progress.level : 1;
  progress.owned = owned;
  progress.level = owned ? level : 0;
  return owned ? Math.max(0, level - previousUpgradeLevel) : 0;
}
