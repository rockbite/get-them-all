/** Generate the playable world restaurants and the 60-city itinerary from Eatventure 1.55.5. */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BigNumber } from '../../src/game-data/BigNumber';
import { referenceRankPrice } from '../../src/game/economy/EconomicReference';
import type { ReferenceServiceDef } from '../../src/game/economy/types';

const recovery = process.argv[2];
if (!recovery) throw new Error('Usage: tsx tools/sim/generate-reference-shop.ts <recovered export folder>');

type Effect = 'cars' | 'tableSeats' | 'crew' | 'walkSpeedIncrease' | 'customers' | 'value' | 'cookSpeedIncrease';
type Entry = { kind: Effect; price: string; effect: string; station?: number; workerArea?: number; index: number };
type SourceShop = { restaurant: string; upgradeConfig: string; stationConfig: string; maxLevel: number;
  sourceLevelIndex: number; service: ReferenceServiceDef; upgrades: Entry[] };
const reader = fileURLToPath(new URL('./read-reference-shops.py', import.meta.url));
const { shops, itinerary }: { shops: SourceShop[]; itinerary: string[][] } = JSON.parse(
  execFileSync('python3', [reader, recovery], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));

function stationId(venue: number, station: string, cook: boolean, ordinal: number, multiplier: number) {
  if (venue === 0) return 'frequent-trains';
  if (venue < 3) return station + '-' + (cook ? 'people' : 'value') + '-' + (ordinal + 1);
  if (cook && ordinal < 2) return station + '-walkers-2-' + [0, 2][ordinal];
  if (!cook && ordinal < 4) return station + '-value-' + multiplier + '-' + [1, 3, 4, 5][ordinal];
  return station + (cook ? '-prep-' : '-profit-') + (ordinal + 1);
}

function supportId(shop: SourceShop, kind: Effect, ordinal: number) {
  // Keep previously issued receipts for the corresponding purchases on the original seven routes.
  if (kind === 'value') return 'all-value-' + ordinal;
  if (kind === 'crew') return ordinal === 1 ? 'motor-tune-up' : 'crew-' + ordinal;
  if (kind === 'walkSpeedIncrease') return 'walk-' + ordinal;
  if (kind === 'cars') return shop.restaurant === 'DriveThru' && ordinal === 1 ? 'commuter-groups' : 'car-' + ordinal;
  if (kind === 'tableSeats') return shop.restaurant === 'FineDining' && ordinal === 1 ? 'commuter-groups' : 'table-' + ordinal;
  if (kind === 'customers') {
    const firstTwo = shop.sourceLevelIndex === 0 ? ['bring-a-friend', 'bring-the-family'] : ['commuter-pairs', 'commuter-groups'];
    return firstTwo[ordinal - 1] ?? 'commuters-' + ordinal;
  }
  throw new Error('Unknown support upgrade: ' + kind);
}

// Native system 4521 creates the categories in this order before sorting by price.
const precedence: Record<Effect, number> = { cars: 0, tableSeats: 1, crew: 2, walkSpeedIncrease: 3,
  customers: 4, value: 6, cookSpeedIncrease: 7 };
const order = (row: Entry) => row.kind === 'value' && row.station !== undefined ? 5 : precedence[row.kind];

const generated = shops.map(shop => {
  const { upgrades, sourceLevelIndex, ...metadata } = shop;
  const ceilings = shop.service.stationSlots.map((_, s) =>
    referenceRankPrice(sourceLevelIndex, s, shop.maxLevel, 1, new BigNumber()));
  const steps = new Map<Effect, number>();
  const rows = upgrades.map(row => ({ ...row, amount: BigNumber.fromSaveString(row.price) }))
    // Each station's source lists are ascending; the native cutoff is inclusive.
    .filter(row => row.station === undefined || !ceilings[row.station].lessThen(row.amount))
    .sort((a, b) => {
      if (a.amount.lessThen(b.amount)) return -1;
      if (b.amount.lessThen(a.amount)) return 1;
      return order(a) - order(b);
    })
    .map(row => {
      const effect = Number(row.effect);
      const station = row.station === undefined ? undefined : String.fromCharCode(97 + row.station);
      let id: string;
      if (station) {
        id = stationId(sourceLevelIndex, station, row.kind === 'cookSpeedIncrease', row.index, effect);
      } else {
        const ordinal = (steps.get(row.kind) ?? 0) + 1;
        steps.set(row.kind, ordinal);
        id = supportId(shop, row.kind, ordinal);
      }
      return { id, price: row.price, ...(station && { station }), ...('workerArea' in row && { workerArea: row.workerArea }),
        [row.kind]: effect };
    });
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Duplicate purchase ID: ' + shop.restaurant);
  const header = JSON.stringify(metadata);
  return '  ' + header.slice(0, -1) + ', "upgrades": [\n' + rows.map(row => '    ' + JSON.stringify(row)).join(',\n') + '\n  ]}';
});
const data = new URL('../../src/game/data/', import.meta.url);
writeFileSync(new URL('reference-shop.json', data), '[\n' + generated.join(',\n') + '\n]\n');
writeFileSync(new URL('reference-itinerary.json', data), '[\n' + itinerary.map(city => '  ' + JSON.stringify(city)).join(',\n') + '\n]\n');
