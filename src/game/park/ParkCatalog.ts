import { BigNumber } from '../../game-data/BigNumber';
import source from '../data/park.json';

export type ParkAttractionKey = 'trampoline' | 'slide' | 'teacups' | 'ferris' | 'bumper' | 'swings' | 'stage';
export interface ParkPoint { x: number; z: number }
export interface ParkAttraction {
  readonly id: number;
  readonly key: ParkAttractionKey;
  readonly title: string;
  readonly position: Readonly<ParkPoint>;
  readonly footprint: Readonly<{ width: number; depth: number }>;
  readonly entry: Readonly<ParkPoint>;
  readonly exit: Readonly<ParkPoint>;
  readonly queue: Readonly<{ origin: Readonly<ParkPoint>; columns: number; rows: number; spacing: number }>;
  readonly capacity: number;
  readonly interactionDuration: number;
  readonly reward: BigNumber;
  readonly cost: BigNumber;
  readonly currency: 'gems' | 'happiness';
}

const keys: readonly ParkAttractionKey[] = ['trampoline', 'slide', 'teacups', 'ferris', 'bumper', 'swings', 'stage'];
const finitePoint = (p: ParkPoint) => Number.isFinite(p.x) && Number.isFinite(p.z);
export const parkAttractions: readonly ParkAttraction[] = Object.freeze(source.attractions.map((row, i) => {
  if (row.id !== i + 1 || !keys.includes(row.key as ParkAttractionKey) || !row.title.trim()
    || !finitePoint(row.position) || !finitePoint(row.entry) || !finitePoint(row.exit)
    || !finitePoint(row.queue.origin) || !Number.isInteger(row.queue.columns) || row.queue.columns < 1
    || !Number.isInteger(row.queue.rows) || row.queue.rows < 1
    || row.queue.spacing < source.layout.visitorRadius * 4 + .1 || row.footprint.width <= 0 || row.footprint.depth <= 0
    || !Number.isInteger(row.capacity) || row.capacity < 1 || row.interactionDuration <= 0
    || !/^[1-9]\d*$/.test(row.happiness) || !/^(0|[1-9]\d*)$/.test(row.cost)
    || row.currency !== 'gems' && row.currency !== 'happiness') throw Error('Invalid park attraction config: ' + row.id);
  return Object.freeze({ ...row, key: row.key as ParkAttractionKey, currency: row.currency as 'gems' | 'happiness',
    reward: new BigNumber(row.happiness), cost: new BigNumber(row.cost) });
}));

export const parkLayout = Object.freeze(source.layout);
if (!finitePoint(parkLayout.start) || !finitePoint(parkLayout.gate) || parkLayout.walkingSpeed <= 0
  || parkLayout.visitorRadius <= 0 || parkLayout.gateRadius <= 0)
  throw Error('Invalid park layout config');

export function parkAttraction(id: number): ParkAttraction {
  if (!Number.isInteger(id) || id < 1 || id > parkAttractions.length) throw Error('Unknown park attraction: ' + id);
  return parkAttractions[id - 1];
}

export function parkAttractionCost(id: number, out: BigNumber) { return out.set(parkAttraction(id).cost); }
