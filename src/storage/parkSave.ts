import { BigNumber } from '../game-data/BigNumber';
import { parkAttractions } from '../game/park/ParkCatalog';

export interface ParkProgress {
  happiness: string;
  unlocked: number[];
}

/** Rescue-only and train saves begin a new park without changing their existing wallet or story. */
export function freshParkProgress(): ParkProgress { return { happiness: '0', unlocked: [] }; }

export function readParkProgress(value: unknown): ParkProgress {
  if (value === undefined) return freshParkProgress();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid saved park');
  const park = value as Record<string, unknown>;
  if (typeof park.happiness !== 'string' || park.happiness.startsWith('-'))
    throw Error('Invalid saved Happiness');
  const happiness = BigNumber.fromSaveString(park.happiness);
  if (happiness.toSaveString() !== park.happiness) throw Error('Invalid saved Happiness');
  if (!Array.isArray(park.unlocked) || park.unlocked.length > parkAttractions.length)
    throw Error('Invalid saved park progression');
  const unlocked: number[] = [];
  for (let index = 0; index < park.unlocked.length; index++) {
    const id = park.unlocked[index];
    if (id !== parkAttractions[index].id) throw Error('Invalid saved park unlock sequence');
    unlocked.push(id);
  }
  return { happiness: park.happiness, unlocked };
}
