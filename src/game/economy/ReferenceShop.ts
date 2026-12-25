import { balanceAmount } from '../../game-data/balance/amount';
import { BigNumber } from '../../game-data/BigNumber';
import { progression, shops, bindBalance } from '../../game-data/balance/runtime';
import itinerary from '../data/reference-itinerary.json';
import legacyTransport from '../data/transport-shop.json';
import type { UpgradeDef } from './types';

let byRestaurant = new Map(shops.map(shop => [shop.restaurant, shop]));
bindBalance(() => { byRestaurant = new Map(shops.map(shop => [shop.restaurant, shop])); });

// These four original cities have six restaurants. Our map inserts a nearby seven-station
// Drive Thru before each finale. Record the donor city so each added stop is traceable.
const donorCities = new Map([[2, 1], [17, 19], [32, 31], [47, 49]]);
const extraIndex = 5;

function restaurantShop(asset: string) {
  const shop = byRestaurant.get(asset);
  if (!shop) throw new RangeError('Unknown campaign restaurant ' + asset);
  return shop;
}

/** The seven-stop transport map wraps after city 60. Original restaurant positions stay native. */
export function campaignRestaurant(levelIndex: number, displayedCity: number) {
  if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex > 6 ||
      !Number.isSafeInteger(displayedCity) || displayedCity < 1) throw new RangeError('Invalid campaign restaurant position');
  const city = (displayedCity - 1) % itinerary.length + 1;
  const donor = donorCities.get(city);
  const extra = donor !== undefined && levelIndex === extraIndex;
  const sourceLevelIndex = donor !== undefined && levelIndex > extraIndex ? levelIndex - 1 : levelIndex;
  const sourceCity = extra ? donor : city;
  const shop = restaurantShop(itinerary[sourceCity - 1][sourceLevelIndex]);
  return { restaurant: shop.restaurant, sourceCity, sourceLevelIndex, extra, maxLevel: shop.maxLevel,
    stationCount: shop.service.stationSlots.length, service: shop.service };
}

/** Unscaled source prices. Each call returns fresh mutable BigNumbers. */
export function campaignShop(restaurant: string): UpgradeDef[] {
  const rows: UpgradeDef[] = restaurantShop(restaurant).upgrades.map(row => ({
    ...row, price: balanceAmount(row.price),
  }));
  const policy = progression.venueWheelParts;
  const parts = rows.filter(row => row.crew || row.customers || row.tableSeats || row.cars);
  // Catalog order is the authored shop price order. Assignment stays fixed if players buy out of order.
  let nextDrivePart: 'gear' | 'coast' = 'gear';
  const stats = parts.map((_, i) => {
    if (policy.widthPurchases.includes(i + 1)) return 'width';
    const stat = nextDrivePart;
    nextDrivePart = stat === 'gear' ? 'coast' : 'gear';
    return stat;
  });
  const count = (stat: string) => Math.max(1, stats.filter(s => s === stat).length);
  const amounts = {
    width: policy.widthFactor,
    gear: Math.min(policy.gearStep, policy.maxGear ** (1 / count('gear'))),
    coast: Math.min(policy.coastStepSeconds, Math.floor(100 * policy.maxCoastSeconds / count('coast')) / 100),
  };
  parts.forEach((row, i) => { row.wheelPart = { stat: stats[i], amount: amounts[stats[i]] }; });
  return rows;
}

/** Earlier versions sold the San Francisco shops at all cities. Restore discontinued receipts
 * and their historical prices even when a current restaurant no longer sells the purchase. */
export function retiredCampaignUpgrades(levelIndex: number, base: readonly UpgradeDef[], active: readonly UpgradeDef[]) {
  const offered = new Set(active.map(row => row.id));
  const previous = new Map(base.map(row => [row.id, row]));
  const historical = legacyTransport[levelIndex];
  const original = restaurantShop(itinerary[0][levelIndex]);
  for (const row of original.upgrades) {
    if (offered.has(row.id) || (row.station === undefined && row.value === undefined)) continue;
    const old = previous.get(row.id);
    previous.set(row.id, { ...row, price: balanceAmount(row.price), title: old?.title, requires: old?.requires,
      walkers: old?.walkers, arrivalInterval: old?.arrivalInterval });
  }
  if (historical) {
    const pace = base.filter(row => row.walkSpeed !== undefined);
    for (const [i, row] of pace.entries()) {
      previous.set(row.id, { ...row, price: BigNumber.fromSaveString(historical.pace[i]), requires: pace[i - 1]?.id });
    }
    previous.set('commuter-pairs', { id: 'commuter-pairs', title: 'Buddy System', station: 'a',
      arrivalParty: 2, price: BigNumber.fromSaveString(historical.recruit) });
    previous.set('commuter-groups', { id: 'commuter-groups', title: 'Family Boarding', station: 'a',
      arrivalParty: 3, requires: 'commuter-pairs', price: BigNumber.fromSaveString(historical.group) });
    previous.set('motor-tune-up', { id: 'motor-tune-up', title: 'Backup Drive',
      motorSpeed: 1.25, price: BigNumber.fromSaveString(historical.motor) });
  }
  return [...previous.values()].filter(row => !offered.has(row.id));
}
