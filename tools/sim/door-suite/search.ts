// Rank feasible whole-city paths, so a locally attractive choice cannot lock out a later venue.
import { BigNumber } from '../../../src/game-data/BigNumber';
import type { DoorLevels } from '../../../src/game/economy/types';

export const drives = ['motor', 'size', 'blade'] as const;
export const hardwareKey = (d: DoorLevels) => drives.map(k => d[k]).join('-');
export const distance = (a: DoorLevels, b: DoorLevels) => drives.reduce((sum,k) => sum + Math.abs(a[k]-b[k]), 0);

export function candidates(base: DoorLevels, minimum: DoorLevels, maximum: DoorLevels, radius: number) {
  const ranks = (key: typeof drives[number]) => {
    const first = Math.max(minimum[key], base[key] - radius);
    const last = Math.min(maximum[key], base[key] + radius);
    return Array.from({length: Math.max(0, last-first+1)}, (_, i) => first+i);
  };
  const result: DoorLevels[] = [];
  for (const motor of ranks('motor')) for (const size of ranks('size')) for (const blade of ranks('blade')) {
    if (blade > 0 && size === 0) continue; // Blade requires a purchased size rank in LevelRun.
    result.push({...base, motor, size, blade});
  }
  return result;
}

// Only a dimensionless comparison leaves BigNumber. Flow, fares and totals keep their save representations.
export function ratio(numerator: string, denominator: string) {
  const d = BigNumber.fromSaveString(denominator);
  if (d.compareTo(BigNumber.ZERO) <= 0) throw Error('Cannot compare against zero flow');
  return Number(BigNumber.fromSaveString(numerator).div(d).toSaveString());
}

export interface Choice {
  door: DoorLevels; error: number; delta: number; steps: number; rate: string;
  rejected?: string[];
}

interface Path { choices: Choice[]; error: number; steps: number; size: number }
function better(a: Path, b?: Path) {
  return !b || a.error < b.error || (a.error === b.error && (a.steps < b.steps ||
    (a.steps === b.steps && a.size < b.size)));
}

export function choosePath(levels: Choice[][], tolerance: number) {
  let paths: Path[] = [{choices: [], error: 0, steps: 0, size: 0}];
  for (const choices of levels) {
    const next: Path[] = [];
    for (const item of choices) {
      if (item.error > tolerance + 1e-9 || item.rejected?.length) continue;
      let best: Path | undefined;
      for (const prior of paths) {
        const prev = prior.choices.at(-1);
        if (prev && drives.some(k => prev.door[k] > item.door[k])) continue;
        const path = {choices: [...prior.choices, item], error: prior.error + item.error,
          steps: prior.steps + item.steps, size: prior.size + item.door.size};
        if (better(path, best)) best = path;
      }
      if (best) next.push(best);
    }
    paths = next;
  }
  return paths.reduce<Path | undefined>((best, p) => better(p, best) ? p : best, undefined)?.choices;
}

export interface Normal {
  installed: DoorLevels; targetReleasesPerSecond: string; releasedPerSecond: string; paidPerSecond: string;
  unpaidAtStart: string; unpaidAtEnd: string; samplesAtOrAboveLiveLimit: number;
  occupancy: { turns: number; carryingHalfCoverage: {mean: number} };
}
export interface Floors { max_fill_loss: number; min_fill: number; min_paid_share: number; min_supply_share: number }

export function normalFailures(actual: Normal, base: Normal, floors: Floors) {
  if (BigNumber.fromSaveString(actual.releasedPerSecond).compareTo(BigNumber.ZERO) === 0) {
    return ['no station releases in measurement window'];
  }
  const reasons: string[] = [];
  const service = (r: Normal) => ratio(r.paidPerSecond, r.releasedPerSecond);
  if (actual.occupancy.carryingHalfCoverage.mean + 1e-9 <
      Math.max(floors.min_fill, base.occupancy.carryingHalfCoverage.mean - floors.max_fill_loss)) reasons.push('carrying floor too empty');
  if (service(actual) + 1e-9 < Math.max(floors.min_paid_share, Math.min(1, service(base)) - .02)) reasons.push('paid share too low');
  if (ratio(actual.releasedPerSecond, base.releasedPerSecond) < .98) reasons.push('station releases fell by over 2%');
  if (ratio(actual.releasedPerSecond, actual.targetReleasesPerSecond) + 1e-9 < floors.min_supply_share) reasons.push('stations held back supply');
  if (Math.abs(actual.occupancy.turns) < 1) reasons.push('window shorter than one motor rotation');
  return reasons;
}
