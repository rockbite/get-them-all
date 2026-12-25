import { levelCrowdPeak } from '../game/economy/CrowdProgression';
import { campaignWheelRanksAt } from '../game/economy/WheelSteps';
import { doorUpgradeIds, type DoorLevels, type LevelDef, type RunSnapshot } from '../game/economy/types';

/** Earlier native shops share wheelCatalog 1. Preserve hardware sold before their caps changed. */
export function previousNativeDoorLimits(city: number, venue: number): DoorLevels {
  const limits = campaignWheelRanksAt(levelCrowdPeak(city, venue));
  const airport = venue === 7;
  if (city === 1) {
    limits.gear = Math.max(limits.gear, 4);
    limits.flywheel = Math.max(limits.flywheel, 4);
  }
  limits.motor = Math.max(limits.motor, venue === 1 ? 4 : airport && city >= 10 ? 9 : 7);
  if (airport && city >= 7) {
    const size = city === 9 || city >= 16 ? 12 : 11;
    limits.size = Math.max(limits.size, size);
    if (city >= 10) limits.blade = Math.max(limits.blade, 5);
  }
  // The compact shop first sold the final motor at Heliport 11 and Airport 8.
  if ((venue === 6 && city >= 11) || (airport && city >= 8)) {
    limits.motor = Math.max(limits.motor, 8);
    limits.blade = Math.max(limits.blade, airport && city >= 15 ? 5 : 2);
  }
  return limits;
}

// Each split inserts one purchase between two existing ranks throughout the city.
const splits = [['size',2], ['motor',5], ['size',4], ['size',5], ['motor',7], ['size',6]] as const;
type StepMap = Record<'size' | 'motor', number[]>;

const maps = Array.from({length:splits.length + 1}, (_, n) => {
  const steps: StepMap = {motor:[0], size:[0]};
  for (const key of ['motor','size'] as const) {
    for (let r = 1; r <= (key === 'motor' ? 7 : 6); r++) {
      if (splits.slice(0,n).some(([k,rank]) => k === key && rank === r)) steps[key].push(r - .5);
      steps[key].push(r);
    }
  }
  return steps;
});

// Temporary campaign hardware mapped these nominal steps onto the exponential gate curves.
const tiers: StepMap = {
  size: [0, 5, 6.5, 8, 9.5, 10.25, 11],
  motor: [0, 1, 2, 3, 6.5, 7.25, 8, 9],
};
function tierAt(key: keyof StepMap, rank: number) {
  const lo = Math.floor(rank), a = tiers[key][lo], b = tiers[key][Math.ceil(rank)];
  return a + (b - a) * (rank - lo);
}
// Old split ranks were enabled on the same six cities for the entire life of that save format.
const splitCities = [5, 9, 16, 25, 38, 56];
/** Return the historical station-credit/receipt ranks and promote valid hardware once.
 * The two old v3 builds shared a save marker. Keep the stronger hardware when ambiguous. */
export function migrateCampaignDoor(run: RunSnapshot, template: LevelDef, city: number): DoorLevels {
  const extra = splitCities.filter(first => first <= city).length;
  const oldSteps = maps[extra], bought = run.door;
  const nominal = { ...bought };
  for (const key of doorUpgradeIds) {
    const cap = template.door[key].length;
    const mapped = key === 'size' || key === 'motor';
    const raw = bought?.[key];
    const rank = mapped && run.wheelRankUnit === 'purchase' ? oldSteps[key][raw] : raw;
    const validUnit = Number.isInteger(raw) || (mapped && !run.wheelRankUnit && oldSteps[key].includes(raw));
    if (!validUnit || !(rank >= 0 && rank <= cap)) throw new Error(`Invalid legacy ${key} rank ${raw}`);
    nominal[key] = rank;
  }
  const sizeTier = tierAt('size', nominal.size);
  const motorTier = tierAt('motor', nominal.motor);
  // The previous radii started at 3 m, the native catalog starts at 3.6 m.
  run.door = { ...nominal, size:Math.max(bought.size, Math.ceil(sizeTier - Math.log(1.2) / Math.log(1.22))),
    motor:Math.max(bought.motor, Math.ceil(motorTier)) };
  delete run.wheelRankUnit;
  return { ...nominal, size:Math.floor(nominal.size), motor:Math.floor(nominal.motor) };
}
