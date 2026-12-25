/** Compare the campaign offered by LevelRun to a checksummed Eatventure 1.55.5 recovery. */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { campaignRestaurant } from '../../src/game/economy/ReferenceShop';
import { shopUpgrades } from '../../src/game-markers/upgradeMarkers';
import type { ReferenceServiceDef, UpgradeDef } from '../../src/game/economy/types';

const effects = ['cars', 'tableSeats', 'crew', 'walkSpeedIncrease', 'customers', 'value', 'cookSpeedIncrease'] as const;
type Effect = typeof effects[number];
interface Row {
  price: string; kind: Effect; effect: number; station?: string; workerArea?: number;
}
interface FirstRank { base_open_price: string; base_upgrade_price: string; base_item_value: string }
interface Venue {
  first: FirstRank[];
  count: number; cap: number; config: string; ceilings: string[]; service: ReferenceServiceDef; rows: Row[];
}
interface Visit { city: number; stop: number; restaurant: string; renovation: string }
interface Expected { signature: string; price: BigNumber }

const recovery = process.argv[2];
if (!recovery) throw new Error('Usage: tsx tools/economy-audit/campaign-shop.ts <recovery folder> [--itinerary]');
const raw = execFileSync('python3', [fileURLToPath(new URL('campaign-source.py', import.meta.url)), recovery], { encoding: 'utf8' });
const { venues, visits }: { venues: Record<string, Venue>; visits: Visit[] } = JSON.parse(raw);
const authoredExtraDonors = new Map([[2, 1], [17, 19], [32, 31], [47, 49]]);
const itinerary = new Map<string, Visit>();
for (const v of visits) {
  const stop = authoredExtraDonors.has(v.city) && v.stop === 6 ? 7 : v.stop;
  itinerary.set(`${v.city}/${stop}`, v);
}
for (const [city, donorCity] of authoredExtraDonors) {
  const donor = visits.find(v => v.city === donorCity && v.stop === 6);
  if (!donor) throw new Error(`Missing donor for city ${city}`);
  itinerary.set(`${city}/6`, donor);
}
if (visits.length !== 416 || itinerary.size !== 420 || Object.keys(venues).length !== 53) throw new Error('Incomplete source campaign');

function signature(kind: string, effect: number | undefined, station?: string, area?: number) {
  return `${kind}=${effect ?? ''};station=${station ?? '*'};area=${area ?? '*'}`;
}
function liveSignature(row: UpgradeDef) {
  const payloads = effects.filter(key => row[key] !== undefined);
  const incompatible = ['requires', 'arrivalParty', 'motorSpeed', 'walkSpeed', 'walkers', 'crowd', 'fling', 'extraWalkerPercent', 'arrivalInterval', 'slotLoadMultiplier'] as const;
  if (payloads.length !== 1 || incompatible.some(key => row[key] !== undefined)) return `unexpected ${row.id}`;
  return signature(payloads[0], row[payloads[0]], row.station, row.workerArea);
}
// 4521 creates in this order. 4563 orders all entities by price before assigning an index.
function creationOrder(row: Row) {
  if (row.kind === 'value') return row.station ? 5 : 6;
  return row.kind === 'cookSpeedIncrease' ? 7 : effects.indexOf(row.kind);
}
function sourceCatalog(venue: Venue) {
  return venue.rows.filter(row => !row.station ||
    !BigNumber.fromSaveString(venue.ceilings[row.station.charCodeAt(0) - 97]).lessThen(BigNumber.fromSaveString(row.price)))
    .sort((a, b) => creationOrder(a) - creationOrder(b))
    .map(row => ({ signature: signature(row.kind, row.effect, row.station, row.workerArea), price: BigNumber.fromSaveString(row.price) }))
    .sort((a, b) => a.price.lessThen(b.price) ? -1 : b.price.lessThen(a.price) ? 1 : 0);
}
const catalogs = Object.fromEntries(Object.entries(venues).map(([asset, venue]) => [asset, sourceCatalog(venue)]));
// Native Balancing.GetCityPriceMultiplier operates on the absolute zero-based city ID (3290.c and 2108.c).
function nativePriceFactor(city: number) {
  return city <= 22 ? new BigNumber().set(city - 1).mul(0.1).add(1) : new BigNumber().set(city - 19);
}
// Exact decimal inputs converge to double-precision BigNumber mantissas; allow one trillionth for operation order.
function samePrice(a: BigNumber, b: BigNumber) {
  const ratio = new BigNumber().set(a).div(b);
  return !ratio.lessThen(BigNumber.fromSaveString('9.99999999999e-1')) && !BigNumber.fromSaveString('1.000000000001e0').lessThen(ratio);
}
const failures = new Map<string, { count: number; first: string }>();
function mismatch(category: string, note: string) {
  const entry = failures.get(category);
  if (entry) entry.count++;
  else failures.set(category, { count: 1, first: note });
}
let checkedStops = 0, firstPassOffers = 0, otherOffers = 0, purchasedRows = 0;
const displayedCities = [...Array.from({ length: 60 }, (_, i) => i + 1), 61, 62, 121, 160, 601];
const ledger = [];
for (const city of displayedCities) {
  const mapCity = (city - 1) % 60 + 1;
  for (let stop = 1; stop <= 7; stop++) {
    const visit = itinerary.get(`${mapCity}/${stop}`)!;
    const name = visit.restaurant;
    const source = venues[name];
    const def = levelForCity(stop - 1, city);
    const tag = `${city}/${stop} ${name}`;
    const factor = nativePriceFactor(city);
    const expected = catalogs[name].map(row => ({ ...row, price: new BigNumber().set(row.price).mul(factor) }));
    const mapped = campaignRestaurant(stop - 1, city);
    const extra = stop === 6 && authoredExtraDonors.has(mapCity);
    if (mapped.extra !== extra || mapped.sourceCity !== visit.city || mapped.sourceLevelIndex !== visit.stop - 1) mismatch('donor mapping', tag);
    if (city <= 60) firstPassOffers += expected.length;
    else otherOffers += expected.length;
    checkedStops++;
    if (city <= 60) ledger.push({ city, stop, source: name, extraDonorCity: stop === 6 ? authoredExtraDonors.get(city) : undefined,
      live: def.referenceService?.restaurant, routes: def.stations.length, cap: def.maxStationLevel, purchases: def.upgrades.length });
    if (def.stations.length !== source.count || def.maxStationLevel !== source.cap) mismatch('venue shape', tag);
    for (const key of Object.keys(source.service) as (keyof ReferenceServiceDef)[]) {
      if (JSON.stringify(def.referenceService?.[key]) !== JSON.stringify(source.service[key])) mismatch(`service ${key}`, tag);
    }
    const run = new LevelRun(def);
    const fee = BigNumber.fromSaveString(visit.renovation).div(nativePriceFactor(visit.city)).mul(factor);
    const feeRatio = new BigNumber().set(run.finishPrice).div(fee);
    if (feeRatio.lessThen(BigNumber.fromSaveString('9.9999999e-1')) || BigNumber.fromSaveString('1.00000001e0').lessThen(feeRatio)) mismatch('renovation price', tag);
    for (const [station, row] of source.first.entries()) {
      const defStation = def.stations[station];
      if (!defStation) continue;
      const nextPrice = run.stationCost(station);
      const opening = BigNumber.fromSaveString(station === 0 ? row.base_upgrade_price : row.base_open_price).mul(factor);
      if (!nextPrice || !samePrice(nextPrice, opening)) mismatch('next station purchase', `${tag} station ${station + 1}`);
      if (!samePrice(new BigNumber().set(defStation.firstCost), BigNumber.fromSaveString(row.base_upgrade_price).mul(factor))) mismatch('first rank price', `${tag} station ${station + 1}`);
      if (!samePrice(new BigNumber().set(defStation.value), BigNumber.fromSaveString(row.base_item_value))) mismatch('base dish cash', `${tag} station ${station + 1}`);
    }
    if (run.upgradeOrder.length !== expected.length) mismatch('catalog size', `${tag} ${run.upgradeOrder.length}/${expected.length}`);
    // The native shop is available independently of locked routes. At the venue's initial state,
    // walking the live purchase path also exercises row removal, price lookup and replenishment.
    let idx = 0;
    while (idx < expected.length) {
      const rows = [...shopUpgrades(run)];
      const nativeWindow = Math.min(50, expected.length - idx);
      if (rows.length !== nativeWindow) mismatch('visible native scroll count', `${tag} ${rows.length}/${nativeWindow}`);
      if (!rows.length) { mismatch('live rows unavailable', `${tag} ${idx}/${expected.length}`); break; }
      for (const row of rows) {
        const want: Expected | undefined = expected[idx];
        if (!want) { mismatch('extra live offer', `${tag} ${row.id}`); break; }
        if (liveSignature(row) !== want.signature) mismatch('offer order/effect/target', `${tag} #${idx + 1} ${liveSignature(row)} expected ${want.signature}`);
        if (!samePrice(run.upgradePrice(row.id), want.price)) mismatch('offer price', `${tag} #${idx + 1} ${run.upgradePrice(row.id).toSaveString()} expected ${want.price.toSaveString()}`);
        if (!run.buyUpgrade(row.id) || !run.has(row.id)) throw new Error(`Offered purchase rejected: ${tag} ${row.id}`);
        purchasedRows++;
        idx++;
      }
    }
    if (shopUpgrades(run).length) mismatch('unconsumed live offers', tag);
  }
}
console.log(JSON.stringify({ nativeVisits: visits.length, customStops: authoredExtraDonors.size,
  restaurants: Object.keys(venues).length, upgradeConfigs: new Set(Object.values(venues).map(v => v.config)).size,
  checkedStops, firstPassOffers, rolloverOffers: otherOffers, purchasedRows, failures: Object.fromEntries(failures),
  ...(process.argv.includes('--itinerary') && { itinerary: ledger }) }, null, 2));
if (failures.size) process.exitCode = 1;
