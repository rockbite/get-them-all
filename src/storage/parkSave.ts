import { BigNumber } from '../game-data/BigNumber';
import { parkAttractions } from '../game/park/ParkCatalog';

export interface ParkProgress {
  version: 2;
  happiness: string;
  /** Stable attraction keys survive changes to catalog order. Only paid parts are stored. */
  parts: Record<string, number>;
}

export function freshParkProgress(): ParkProgress { return { version: 2, happiness: '0', parts: {} }; }

export function readParkProgress(value: unknown): ParkProgress {
  if (value === undefined) return freshParkProgress();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid saved park');
  const park = value as Record<string, unknown>;
  if (typeof park.happiness !== 'string' || park.happiness.startsWith('-')) throw Error('Invalid saved Happiness');
  const happiness = BigNumber.fromSaveString(park.happiness);
  if (happiness.toSaveString() !== park.happiness) throw Error('Invalid saved Happiness');
  const parts: Record<string, number> = {};
  if (park.version === undefined) {
    // Retain the identity of completed rides, even trampoline-only saves. Loading never writes or refunds.
    const legacyKeys = ['trampoline', 'slide', 'teacups', 'ferris', 'bumper', 'swings', 'stage'];
    if (!Array.isArray(park.unlocked) || park.unlocked.length > legacyKeys.length)
      throw Error('Invalid saved park progression');
    park.unlocked.forEach((id, index) => {
      if (id !== index + 1) throw Error('Invalid saved park unlock sequence');
      const ride = parkAttractions.find(a => a.key === legacyKeys[index])!;
      parts[ride.key] = ride.parts.length;
    });
  } else {
    if (park.version !== 2) throw Error('Unsupported park save version');
    if (!park.parts || typeof park.parts !== 'object' || Array.isArray(park.parts)) throw Error('Invalid saved park parts');
    for (const [key, count] of Object.entries(park.parts)) {
      const ride = parkAttractions.find(a => a.key === key);
      if (!ride || typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > ride.parts.length)
        throw Error('Invalid saved park part count');
      parts[key] = count;
    }
    // The teacup/trampoline swap can leave a paid, unfinished trampoline behind the new next plot.
    // Accept prefixes of either authored order, including while the player builds the new earlier ride.
    const previousOrder = ['slide', 'trampoline', 'teacups', 'ferris', 'bumper', 'swings', 'stage'];
    const currentOrder = parkAttractions.map(a => a.key);
    const complete = (key: string) => parts[key] === parkAttractions.find(a => a.key === key)!.parts.length;
    for (const ride of parkAttractions) if (parts[ride.key] && parts[ride.key] < ride.parts.length) {
      const valid = [currentOrder, previousOrder].some(order => order.slice(0, order.indexOf(ride.key)).every(complete));
      if (!valid) throw Error('Invalid saved park construction sequence');
    }
  }
  return { version: 2, happiness: park.happiness, parts };
}
