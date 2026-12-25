import type { BigNumber } from '../../game-data/BigNumber';
import type { LevelDef, UpgradeDef } from './types';

/** Keep authored order when BigNumber considers two prices equal. */
export function smallestFirst(a: BigNumber, b: BigNumber) {
  return a.lessThen(b) ? -1 : b.lessThen(a) ? 1 : 0;
}

/** Sort ring purchases by price; gem offers have explicit positions and are never compared with rings. */
export function orderUpgrades(def: LevelDef, price: (id: string) => BigNumber) {
  const rows = def.upgrades.filter(row => !row.gemOffer).sort((a, b) => smallestFirst(price(a.id), price(b.id)));
  const gems = def.upgrades.filter(row => row.gemOffer).sort((a, b) => a.gemOffer!.position - b.gemOffer!.position);
  for (const row of gems) rows.splice(Math.min(row.gemOffer!.position - 1, rows.length), 0, row);
  return rows;
}

/** Route-specific offers start with the first service. Walking upgrades serve the interchange. */
export function campaignRouteReady(upgrade: UpgradeDef, def: LevelDef, ranks: readonly number[], openStations: number) {
  if (def.referenceService) return true;
  if (upgrade.walkSpeed !== undefined && openStations < 2) return false;
  return !upgrade.station || ranks[def.stations.findIndex(s => s.id === upgrade.station)] > 0;
}
