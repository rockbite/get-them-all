import { BigNumber } from '../../game-data/BigNumber';
import source from '../data/park.json';

export type ParkAttractionKey = 'trampoline' | 'slide' | 'teacups' | 'ferris' | 'bumper' | 'swings' | 'stage';
export interface ParkPoint { x: number; z: number }
export interface ParkConstructionPart {
  readonly id: string;
  readonly title: string;
  readonly cost: BigNumber;
  readonly requiresPopulation: number;
  readonly visuals: readonly string[];
  readonly preview: string;
}
export interface ParkAttraction {
  readonly id: number;
  readonly key: ParkAttractionKey;
  readonly title: string;
  readonly position: Readonly<ParkPoint>;
  readonly footprint: Readonly<{ width: number; depth: number }>;
  /** Turns the ride on its plot so its best side meets the camera (radians). */
  readonly facing: number;
  readonly entry: Readonly<ParkPoint>;
  readonly exit: Readonly<ParkPoint>;
  readonly queue: Readonly<{ origin: Readonly<ParkPoint>; columns: number; rows: number; overflowRows: number; spacing: number; vertical?: boolean; overflowX?: number }>;
  readonly capacity: number;
  readonly interactionDuration: number;
  readonly reward: BigNumber;
  readonly cost: BigNumber;
  readonly currency: 'gems' | 'happiness';
  readonly parts: readonly ParkConstructionPart[];
}

const keys: readonly ParkAttractionKey[] = ['trampoline', 'slide', 'teacups', 'ferris', 'bumper', 'swings', 'stage'];
const finitePoint = (p: ParkPoint) => Number.isFinite(p.x) && Number.isFinite(p.z);
export const parkAttractions: readonly ParkAttraction[] = Object.freeze(source.attractions.map((row, i) => {
  if (row.id !== i + 1 || !keys.includes(row.key as ParkAttractionKey) || !row.title.trim()
    || !finitePoint(row.position) || !finitePoint(row.entry) || !finitePoint(row.exit)
    || !finitePoint(row.queue.origin) || !Number.isInteger(row.queue.columns) || row.queue.columns < 1
    || !Number.isInteger(row.queue.rows) || row.queue.rows < 1
    || 'vertical' in row.queue && typeof row.queue.vertical !== 'boolean'
    || 'overflowX' in row.queue && !Number.isFinite(row.queue.overflowX)
    || !Number.isInteger(row.queue.overflowRows) || row.queue.overflowRows < 1 || !Number.isFinite(row.facing)
    || row.queue.spacing < source.layout.visitorRadius * 4 + .1 || row.footprint.width <= 0 || row.footprint.depth <= 0
    || !Number.isInteger(row.capacity) || row.capacity < 1 || row.interactionDuration <= 0
    || row.key === 'swings' && row.capacity % 2 !== 0
    || !/^[1-9]\d*$/.test(row.happiness) || !/^(0|[1-9]\d*)$/.test(row.cost)
    || row.currency !== 'gems' && row.currency !== 'happiness') throw Error('Invalid park attraction config: ' + row.id);
  const ids = new Set<string>(), visuals = new Set<string>(), total = new BigNumber();
  if (!row.parts.length) throw Error('Park attraction needs construction parts');
  const parts = row.parts.map(part => {
    if (!part.id || ids.has(part.id) || !part.title.trim() || !/^[1-9]\d*$/.test(part.cost)
      || !Number.isSafeInteger(part.requiresPopulation) || part.requiresPopulation < 0 || !part.preview
      || !part.visuals.length || part.visuals.some(key => !key || visuals.has(key)))
      throw Error('Invalid park construction part: ' + row.key);
    ids.add(part.id);
    for (const key of part.visuals) visuals.add(key);
    const cost = new BigNumber(part.cost); total.add(cost);
    return Object.freeze({ ...part, cost, visuals: Object.freeze([...part.visuals]) });
  });
  const cost = new BigNumber(row.cost);
  if (total.compareTo(cost) !== 0) throw Error('Park part costs must equal attraction cost: ' + row.key);
  return Object.freeze({ ...row, key: row.key as ParkAttractionKey, currency: row.currency as 'gems' | 'happiness',
    facing: row.facing * Math.PI / 180,
    parts: Object.freeze(parts), reward: new BigNumber(row.happiness), cost });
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
