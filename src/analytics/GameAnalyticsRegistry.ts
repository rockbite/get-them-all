import type { LevelRun } from '../game/economy/LevelRun';

// Stable across players, including those who act before a hint appears.
export const tutorialSteps = {
  turn_wheel: 1, admit_1: 2, admit_2: 3, admit_3: 4,
  claim_admission_quest: 5, open_upgrade_dock: 6, open_first_station_card: 7,
} as const;
export type TutorialStep = keyof typeof tutorialSteps;

export function stationProgress(ranks: readonly number[], maxRank: number) {
  // Station A's first rank is granted on entry. Each other rank is one paid purchase.
  const purchased = ranks.reduce((total, rank) => total + rank, -1);
  const required = ranks.length * maxRank - 1;
  return {
    station_ranks_bought: purchased, station_ranks_required: required,
    station_progress_pct: required ? Math.floor(100 * purchased / required) : 100,
    stations_open: ranks.filter(rank => rank > 0).length,
  };
}

/** Eligibility, not button exposure. Gear and hand turning are there from the start and are left out. */
export function accessibleFeatures(run: LevelRun): string[] {
  const ids: string[] = [];
  for (const id of ['motor', 'flywheel', 'size', 'blade'] as const) if (run.doorOffered(id)) ids.push(id);
  return ids;
}
