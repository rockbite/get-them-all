import { ratedAngularSpeed } from '../gate/BladeProfile';
import { extraHandTarget, normalCrankSpeed } from '../gate/FlywheelDrive';
import preferred from '../preferred.json';
import table from '../data/door-capacity.json';
import { balance, motorSpeed, radiusAt } from '../UpgradeCatalog';
import tuning from '../data/wheel-flow.json';
import { measure } from '../crowd/SparseWheelProbe';
import { doorHardCaps, type DoorLevels, type LevelDef } from './types';

/**
 * What the door can pass, read from the table `npm run door:measure` measures on the real door.
 * `cells[blade][size]` lists door speeds in rad/s, ascending from rest to the fastest measured
 * speed, and the walkers admitted per second at each. The measurements use the gameplay preset.
 */
interface Cell { speeds: number[]; perSecond: number[] }
const cells: Record<string, Record<string, Cell | undefined> | undefined> = table.cells;

for (const [blade, sizes] of Object.entries(table.cells)) {
  for (const [size, { speeds, perSecond }] of Object.entries<Cell>(sizes)) {
    if (!speeds.length || speeds.some(speed => !Number.isFinite(speed) || speed < 0) || perSecond.length !== speeds.length
      || speeds.some((speed, i) => i > 0 && !(speed > speeds[i - 1])) || perSecond.some(rate => !Number.isFinite(rate) || rate < 0)) {
      throw new Error(`door-capacity.json: blade ${blade}, size ${size} needs ascending measured speeds and a rate for each`);
    }
  }
}

/**
 * Door speed in rad/s, by the formulas of Gate.update. `handTurnsPerSecond` is how fast the
 * pointer circles the door, held steady long enough for the flywheel to spin up.
 */
export function doorSpeed(door: DoorLevels, handTurnsPerSecond: number, motorMultiplier = 1, gearGain = 1): number {
  const ratio = balance.gearRatios[door.gear];
  if (ratio === undefined) throw new Error(`There is no gear ratio for gear level ${door.gear}`);
  const radius = radiusAt(door.size, preferred.radius);
  const hand = 2 * Math.PI * Math.max(0, handTurnsPerSecond) * gearGain / ratio;
  const motor = motorSpeed(door.motor, door.blade, radius, motorMultiplier);
  const rating = normalCrankSpeed(ratedAngularSpeed(door.blade, radius), door.gear) * gearGain;
  const handRoom = Math.max(0, rating - motor);
  const direct = motor + Math.min(handRoom, hand);
  return door.flywheel ? direct + extraHandTarget(hand, handRoom, rating) : direct;
}

/** A cell can be a complete speed sweep or a single independently observed operating point. */
function measuredCapacity(door: DoorLevels, hand: number, motor: number): number | undefined {
  const cell = cells[door.blade]?.[door.size];
  if (!cell) return;
  const { speeds, perSecond } = cell;
  const speed = doorSpeed(door, hand, motor);
  const high = speeds.findIndex(value => value >= speed);
  if (high < 0) return;
  if (speeds[high] === speed) return perSecond[high];
  if (!high) return;
  const low = high - 1;
  return perSecond[low] + (perSecond[high] - perSecond[low]) * (speed - speeds[low]) / (speeds[high] - speeds[low]);
}

const direct = new Map<string, number>();

/** Stored physical measurement or interpolation between two measured wheels. */
export function listedDoorCapacity(door: DoorLevels, hand = 0, motor = 1): number | undefined {
  const exact = measuredCapacity(door, hand, motor);
  if (exact !== undefined) return exact;
  const sizes = table.sizes;
  const higher = sizes.findIndex(size => size >= door.size);
  if (higher > 0 && sizes[higher] !== door.size) {
    const lower = sizes[higher - 1], upper = sizes[higher];
    const a = measuredCapacity({...door, size:lower}, hand, motor);
    const b = measuredCapacity({...door, size:upper}, hand, motor);
    if (a !== undefined && b !== undefined) {
      const fraction = (radiusAt(door.size,1) - radiusAt(lower,1)) / (radiusAt(upper,1) - radiusAt(lower,1));
      return a + (b - a) * fraction;
    }
  }
}

/** Offline diagnostics run and cache the physical measurement when the requested
 * configuration has no complete bracket in the saved grid. */
export function doorCapacity(door: DoorLevels, hand = 0, motor = 1): number {
  if (!Number.isInteger(door.blade) || door.blade < 0 || door.blade > doorHardCaps.blade ||
      !Number.isFinite(door.size) || door.size < 0 || door.size > doorHardCaps.size) {
    throw new Error(`Unsupported wheel blade ${door.blade}, size ${door.size}`);
  }
  const listed = listedDoorCapacity(door,hand,motor);
  if (listed !== undefined) return listed;
  const speed = doorSpeed(door,hand,motor);
  const key = `${door.blade},${door.size},${speed}`;
  let rate = direct.get(key);
  if (rate === undefined) {
    rate = measure(door.blade,door.size,speed).perSecond;
    direct.set(key,rate);
  }
  return rate;
}

export function sparseWheelCapacity(_def: LevelDef, bought: DoorLevels, turns = 0, motorMultiplier = 1) {
  return doorCapacity(bought, turns, motorMultiplier);
}

/** Switch to the full-plaza approach before the sparse approach would limit arrivals.
 * Both approaches deliver individuals to the same physical door. */
export function denseThreshold(def: LevelDef, maximum: DoorLevels = { gear: def.door.gear.length, motor: def.door.motor.length, size: def.door.size.length,
    blade: def.door.blade.length, flywheel: def.door.flywheel.length }) {
  return Math.min(tuning.denseDepartureThreshold, tuning.sparseMotorUtilization * doorCapacity(maximum));
}
