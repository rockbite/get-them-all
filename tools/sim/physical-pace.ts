import { preCampaignLevels } from '../../src/game/economy/Balance';
import type { LevelRun } from '../../src/game/economy/LevelRun';

// The route calibrations sampled uniform 15% walking-speed increments for each transport layout.
export const paceStep = 1.15;

export function lastPaceBand(layoutIndex: number) {
  return preCampaignLevels[layoutIndex].upgrades.filter(row => row.walkSpeed !== undefined).length;
}

export function setProbePace(run: LevelRun, band: number) {
  const speed = paceStep ** band;
  run.stationWalkSpeeds.fill(speed);
  Object.defineProperty(run, 'walkSpeed', { value: speed });
}
