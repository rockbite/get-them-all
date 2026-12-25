import type { BigNumber } from '../../src/game-data/BigNumber';
import type { LevelRun } from '../../src/game/economy/LevelRun';
import { doorUpgradeIds, type DoorUpgrade, type UpgradeDef } from '../../src/game/economy/types';

export type Purchase =
  | { kind: 'station'; station: number }
  | { kind: 'upgrade'; id: string }
  | { kind: 'door'; id: DoorUpgrade }
  | { kind: 'finish' };

/** The sizes of pacing.md's Beats table, smallest first. */
export const beatSizes = ['tick', 'small', 'medium', 'large', 'level'] as const;
export type BeatSize = typeof beatSizes[number];

const doorNames: Record<DoorUpgrade, string> = {
  gear: 'Gear', flywheel: 'Flywheel', motor: 'Motor', size: 'Door size', blade: 'Door blades',
};
const doorBeats: Record<DoorUpgrade, BeatSize> = {
  gear: 'small', flywheel: 'small', motor: 'medium', size: 'large', blade: 'large',
};

const stationName = (id: string) => `Station ${id.toUpperCase()}`;

function upgradeLabel(upgrade: UpgradeDef) {
  if (upgrade.wheelPart) return { gear: 'Improved gear ratio', coast: 'Flywheel ballast', width: 'Wider door' }[upgrade.wheelPart.stat];
  if (upgrade.title) return upgrade.title;
  if (upgrade.tableSeats) return 'Boarding seats +' + upgrade.tableSeats;
  if (upgrade.cars) return 'Vehicles +' + upgrade.cars;
  if (upgrade.crew) return 'Crew in area ' + upgrade.workerArea + ' +' + upgrade.crew;
  if (upgrade.customers) return 'Passenger capacity +' + upgrade.customers;
  if (upgrade.walkSpeedIncrease) return 'Increase base walking speed by ' + 100 * upgrade.walkSpeedIncrease + '%';
  if (upgrade.walkSpeed !== undefined) return `Walking speed x${upgrade.walkSpeed}`;
  if (upgrade.crowd !== undefined) return `Plaza capacity x${upgrade.crowd}`;
  if (upgrade.fling !== undefined) return `Fling tips x${upgrade.fling}`;
  const who = upgrade.station === undefined ? 'All stations' : stationName(upgrade.station);
  if (upgrade.cookSpeedIncrease !== undefined) return `${who}: +${100 * upgrade.cookSpeedIncrease}% base service rate`;
  return upgrade.walkers !== undefined ? `${who}: x${upgrade.walkers} outing frequency` : `${who}: x${upgrade.value} value`;
}

function upgradeOf(run: LevelRun, id: string) {
  const upgrade = run.def.upgrades.find(candidate => candidate.id === id);
  if (!upgrade) throw new Error(`${run.def.id} has no upgrade "${id}"`);
  return upgrade;
}

/** Everything on sale right now, except finishing the level. */
export function available(run: LevelRun): Purchase[] {
  const list: Purchase[] = [];
  run.stationLevels.forEach((_, station) => {
    if (run.stationCost(station)) list.push({ kind: 'station', station });
  });
  for (const upgrade of run.nextUpgrades(run.def.upgrades.length)) list.push({ kind: 'upgrade', id: upgrade.id });
  for (const id of doorUpgradeIds) if (run.doorOffered(id) && run.doorPrice(id)) list.push({ kind: 'door', id });
  return list;
}

/** A plain name for the purchase and the size of the beat it gives. Ask before buying it. */
export function describe(run: LevelRun, purchase: Purchase): { label: string; beat: BeatSize } {
  switch (purchase.kind) {
    case 'station': {
      const name = stationName(run.def.stations[purchase.station].id), level = run.stationLevels[purchase.station];
      if (level === 0) return { label: `Open ${name}`, beat: 'large' };
      const star = run.nextStar(purchase.station);
      if (star?.level !== level + 1) return { label: `${name} level ${level + 1}`, beat: 'tick' };
      return { label: `${name} level ${level + 1}: ${star.kind} star`, beat: star.kind === 'walkers' ? 'medium' : 'small' };
    }
    case 'upgrade': {
      const upgrade = upgradeOf(run, purchase.id);
      return { label: upgradeLabel(upgrade), beat: upgrade.walkers !== undefined ? 'medium' : 'small' };
    }
    case 'door':
      return { label: `${doorNames[purchase.id]} level ${run.door[purchase.id] + 1}`, beat: doorBeats[purchase.id] };
    case 'finish':
      return { label: 'Finish the level', beat: 'level' };
  }
}

/** The price, which the run owns. Throws when the purchase is not on sale. */
export function priceOf(run: LevelRun, purchase: Purchase): BigNumber {
  let price: BigNumber | undefined;
  switch (purchase.kind) {
    case 'station': price = run.stationCost(purchase.station); break;
    case 'upgrade': price = run.has(purchase.id) ? undefined : run.upgradePrice(purchase.id); break;
    case 'door': price = run.doorOffered(purchase.id) ? run.doorPrice(purchase.id) : undefined; break;
    case 'finish': price = run.stationsMaxed ? run.finishPrice : undefined; break;
  }
  if (!price) throw new Error(`${run.def.id}: "${describe(run, purchase).label}" is not on sale`);
  return price;
}

/** Applies the purchase to the run. Paying for it is the caller's job. */
export function buy(run: LevelRun, purchase: Purchase): void {
  let done: boolean;
  switch (purchase.kind) {
    case 'station': done = run.upgradeStation(purchase.station); break;
    case 'upgrade': done = run.buyUpgrade(purchase.id); break;
    case 'door': done = run.upgradeDoor(purchase.id); break;
    case 'finish': done = run.stationsMaxed; break;
  }
  if (!done) throw new Error(`${run.def.id} refused a purchase the simulation chose`);
}

/** What is still on the shelf, in plain words: list upgrades by name, door upgrades by how far they got. */
export function leftUnbought(run: LevelRun): string[] {
  const left = run.nextUpgrades(run.def.upgrades.length).map(upgradeLabel);
  for (const id of doorUpgradeIds) {
    const cap = run.doorCap(id);
    if (run.door[id] < cap) left.push(`${doorNames[id]} (${run.door[id]} of ${cap})`);
  }
  return left;
}
