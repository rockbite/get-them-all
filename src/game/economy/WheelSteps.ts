import { BigNumber } from '../../game-data/BigNumber';
import { doorUpgradeIds, type DoorLevels, type DoorUpgrade, type LevelDef, type RunSnapshot } from './types';

// The 20-, 1,000- and 2,500-person rows are paired Steam captures. Intermediate
// purchases and later crowds are design targets detailed in reference-wheel.md.
const counts = (...values: string[]) => values.map(value => new BigNumber(value));
export const wheelCrowdMilestones: Record<DoorUpgrade, readonly BigNumber[]> = {
  gear: counts('1', '75', '270', '1000', '3150', '4200', '5780', '19120', '50000'),
  flywheel: counts('20', '1000', '3500', '5780', '19120'),
  motor: counts('20', '75', '270', '1000', '3200', '4300', '5780', '19120', '50000'),
  size: counts('20', '45', '100', '210', '460', '1000', '3100', '3850', '4750', '5780', '19120', '50000'),
  blade: counts('20', '1000', '3500', '5780', '19120'),
};
export function campaignWheelRanksAt(crowd: BigNumber): DoorLevels {
  function rank(key: DoorUpgrade) {
    return wheelCrowdMilestones[key].filter(target => crowd.compareTo(target) >= 0).length;
  }
  return {gear:rank('gear'), flywheel:rank('flywheel'), motor:rank('motor'), size:rank('size'), blade:rank('blade')};
}

export function wheelAfterLevel(door: Readonly<DoorLevels>, departure?: { location: number; levelIndex: number; earlyV9Wheel?: boolean; earlyGameEnabled?: boolean }): DoorLevels {
  if (departure?.location === 0 && ((departure.earlyGameEnabled && departure.levelIndex < 2)
    || (departure.earlyV9Wheel && departure.levelIndex === 0))) return { ...door };
  return { gear: Math.min(door.gear, 3), flywheel: 0, motor: 0, size: 0, blade: 0 };
}

/** Record the exact hardware preserved from an older save above the current shop cap. */
export function keepInstalledDoor(def: LevelDef, saved: RunSnapshot) {
  delete saved.retainedDoor;
  if (!def.campaign) return saved;
  for (const key of doorUpgradeIds) {
    if (saved.door[key] > def.door[key].length) (saved.retainedDoor ??= {})[key] = saved.door[key];
  }
  return saved;
}
