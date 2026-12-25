import type { DoorLevels } from './types';
import { doorSpeed } from './DoorCapacity';
import { measureWheelOutlet } from '../crowd/SuppliedWheelProbe';
import { ratedAngularSpeed } from '../gate/BladeProfile';
import { radiusAt } from '../UpgradeCatalog';
import preferred from '../preferred.json';
import measurements from '../data/packed-wheel-capacity.json';

interface MeasuredPoint { size: number; blade: number; fraction: number; pace: number; rate: number }

interface CapacityTable {
  samples?: MeasuredPoint[];
  sizes: number[];
  paces: number[];
  fractions: number[];
  rates: Record<string, (number[][] | null)[]>;
}

const table: CapacityTable = measurements;
const radii = table.sizes.map(size => radiusAt(size,preferred.radius));
// Offline and browser engines can round the same speed or walking pace a few ulps apart.
const keyFor = (size: number, blade: number, fraction: number, pace: number) =>
  [size, blade, fraction.toPrecision(12), pace.toPrecision(12)].join(',');
const direct = new Map((table.samples ?? []).map(p => [keyFor(p.size,p.blade,p.fraction,p.pace),p.rate]));

function interpolate(positions: number[], value: number, read: (index: number) => number) {
  const right = positions.findIndex(p => p >= value);
  if (right < 0) return read(positions.length - 1);
  if (!right || value === positions[right]) return read(right);
  const left = right-1;
  const lower = read(left);
  return lower + (read(right)-lower)*(value-positions[left])/(positions[right]-positions[left]);
}

function outletFraction(door: Readonly<DoorLevels>, hand: number, motor: number) {
  return doorSpeed(door,hand,motor) / ratedAngularSpeed(door.blade,radiusAt(door.size,preferred.radius));
}

/** Look up paid exits at a continuously supplied entrance without running the physics probe. */
export function listedSuppliedWheelCapacity(door: Readonly<DoorLevels>, hand = 0, motor = 1, pace = 1) {
  return listedOutlet(door.size, door.blade, outletFraction(door,hand,motor), pace);
}

function listedOutlet(size: number, blade: number, fraction: number, pace: number) {
  const radius = radiusAt(size, preferred.radius);
  const key = keyFor(size,blade,fraction,pace);
  const recorded = direct.get(key);
  if (recorded !== undefined) return recorded;
  if (fraction > table.fractions[table.fractions.length - 1] + 1e-9) return;

  const upper = radii.findIndex(r => r >= radius);
  const lower = upper > 0 && radii[upper] !== radius ? upper-1 : upper;
  const row = (i: number) => table.rates[table.sizes[i]]?.[blade];
  if (upper < 0 || !row(lower) || !row(upper)) return;
  return interpolate(radii,radius,i => {
    const rates = row(i)!;
    return interpolate(table.paces,pace,j => interpolate(table.fractions,fraction,k => rates[j][k]));
  });
}

export function suppliedWheelCapacity(door: Readonly<DoorLevels>, hand = 0, motor = 1, pace = 1) {
  return suppliedOutlet(door.size, door.blade, outletFraction(door,hand,motor), pace);
}

export function suppliedOutlet(size: number, blade: number, fraction: number, pace: number) {
  const listed = listedOutlet(size, blade, fraction, pace);
  if (listed !== undefined) return listed;
  const rate = measureWheelOutlet(size, blade, fraction, pace);
  direct.set(keyFor(size,blade,fraction,pace),rate);
  return rate;
}
