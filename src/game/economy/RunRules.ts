import { BigNumber } from '../../game-data/BigNumber';
import { doorHardCaps, doorUpgradeIds, type DoorUpgrade, type LevelDef, type RunSnapshot } from './types';

// Any one of these upgrades opens the next slot.
export const doorPrerequisites: Record<DoorUpgrade, readonly DoorUpgrade[]> = {
  gear: [], flywheel: ['gear'], motor: ['gear'], size: ['motor', 'flywheel'], blade: ['size'],
};

export function validateRun(def: LevelDef, saved: RunSnapshot) {
  function fail(problem: string): never {
    throw new Error(`The saved run does not fit ${def.id}: ${problem}`);
  }
  const within = (level: number, least: number, most: number) => Number.isInteger(level) && level >= least && level <= most;

  if (!Array.isArray(saved.stations) || saved.stations.length !== def.stations.length) fail(`it needs ${def.stations.length} station levels`);
  saved.stations.forEach((level, i) => {
    // The first station is never locked.
    if (!within(level, i === 0 ? 1 : 0, def.maxStationLevel)) fail(`station ${i} cannot be at level ${level}`);
  });
  if (saved.triageRemaining !== undefined) {
    if (!Array.isArray(saved.triageRemaining) || saved.triageRemaining.length !== def.stations.length ||
        !saved.triageRemaining.every(n => within(n, 0, 10))) fail('invalid station fare windows');
  }
  if (saved.guestFareProgress !== undefined) {
    if (!within(saved.guestFareProgress, 0, 7)) fail('invalid eighth passenger progress');
  }
  if (saved.outbreak !== undefined) {
    const batch = saved.outbreak;
    if (!batch || !within(batch.count, 1, 9) || typeof batch.highestFare !== 'string') fail('invalid outbreak batch');
    if (BigNumber.fromSaveString(batch.highestFare).compareToNumber(0) <= 0) fail('invalid outbreak fare');
  }
  if (!Array.isArray(saved.upgrades)) fail('it has no upgrade list');
  const known = new Set([...def.upgrades, ...(def.retiredUpgrades ?? [])].map(row => row.id));
  const bought = new Set<string>();
  for (const id of saved.upgrades) {
    if (!known.has(id)) fail(`it has the unknown upgrade "${id}"`);
    if (bought.has(id)) fail(`it has the upgrade "${id}" twice`);
    bought.add(id);
  }
  for (const id of doorUpgradeIds) {
    const level = saved.door?.[id];
    const cap = def.campaign && saved.retainedDoor?.[id] === level ? doorHardCaps[id] : def.door[id].length;
    if (!within(level, 0, cap)) fail(`door ${id} cannot be at level ${level}`);
  }
}
