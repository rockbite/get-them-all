// Run in a fresh process after installing the candidate book in the private copy.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BigNumber } from '../../../src/game-data/BigNumber';
import { levelForCity } from '../../../src/game/economy/Balance';
import { LevelRun } from '../../../src/game/economy/LevelRun';
import { doorUpgradeIds, type DoorLevels, type DoorUpgrade } from '../../../src/game/economy/types';
import { keepInstalledDoor } from '../../../src/game/economy/WheelSteps';
import { PlayerSave, SAVE_KEY } from '../../../src/storage/PlayerSave';
import { replay } from '../crowd-pacing-wheel';
import settings from '../crowd-pacing-settings.json';

const [cityText, baselinePath, checkpoints, priceMode] = process.argv.slice(2);
const city = Number(cityText);
const original: DoorLevels[][] = JSON.parse(readFileSync(baselinePath, 'utf8')).cities;
const installedBook: DoorLevels[][] = JSON.parse(readFileSync('src/game/data/crowd-wheel-prices.json', 'utf8')).cities;
const old = original[city-1];
mkdirSync(checkpoints, {recursive:true});
function debut(cities: DoorLevels[][], key: DoorUpgrade, rank: number) {
  const index = cities.findIndex(venues => venues.some(v => v[key]>=rank));
  if (index < 0) return '';
  return (index+1)+'/'+(cities[index].findIndex(v=>v[key]>=rank)+1);
}
for (const mode of ['motor','hand'] as const) {
  for (const [i, rows] of replay(city, mode).entries()) {
    const def = levelForCity(i, city);
    const last = rows.at(-1)!;
    assert.equal(last.action, 'renovate');
    const skipped = [];
    for (const key of doorUpgradeIds) {
      const rank = last.door[key], cap = def.door[key].length;
      if (rank >= cap) continue;
      assert(new BigNumber().set(def.finishPrice).lessThen(new BigNumber().set(def.door[key][rank])), 'Buyer skipped affordable ' + key);
      for (let missing = rank+1; missing <= cap; missing++) {
        assert(debut(installedBook,key,missing) !== city+'/'+(i+1), 'Unpurchased debut '+key+' '+missing+' at '+city+'/'+(i+1));
      }
      skipped.push({key, rank, cap});
    }
    const purchases = [];
    for (const [index, row] of rows.entries()) {
      if (!row.action.startsWith('wheel/')) continue;
      const key = row.action.slice(6) as DoorUpgrade;
      const prev = rows[index - 1];
      const run = new LevelRun(def, keepInstalledDoor(def, {stations:prev.ranks, upgrades:prev.shop, door:prev.door}));
      const price = run.doorPrice(key)!;
      assert.equal(price.compareTo(BigNumber.fromSaveString(row.cost)), 0);
      const wallet = BigNumber.fromSaveString(row.walletBefore);
      assert(wallet.compareTo(price) >= 0);
      assert.equal(wallet.sub(price).compareTo(BigNumber.fromSaveString(row.walletAfter)), 0);
      assert(run.upgradeDoor(key));
      assert.deepEqual(run.door, row.door);
      const rank = row.door[key];
      if (mode === 'motor' && debut(installedBook,key,rank) === city+'/'+(i+1)
          && (priceMode === 'refit' || debut(original,key,rank) !== city+'/'+(i+1))) {
        const state = {city, level:i+1, key, rank, price:row.cost, bought:row.bought,
          ranks:prev.ranks, shop:prev.shop, door:prev.door, after:row.door};
        writeFileSync(join(checkpoints,city+'-'+(i+1)+'-'+key+'-'+rank+'.json'),JSON.stringify(state));
      }
      purchases.push({key, rank, bought:row.bought, seconds:row.time, price:row.cost,
        walletBefore:row.walletBefore, walletAfter:row.walletAfter});
    }
    if (city === 1 && i === 0) {
      for (const key of ['gear','flywheel'] as const) {
        assert.deepEqual(purchases.filter(p => p.key === key).map(p => p.bought),
          settings.wheel.firstVenueHandUpgrades[key], 'Opening tutorial purchase windows moved: ' + key);
      }
    }
    if (mode === 'motor') {
      const priorRun = new LevelRun(def).snapshot();
      priorRun.stations.fill(def.maxStationLevel);
      priorRun.door = old[i];
      const records = new Map([[SAVE_KEY, JSON.stringify({version:3, wheelCatalog:1, venueLayout:'itinerary', location:city-1, levelIndex:i, run:priorRun})]]);
      const storage: Storage = {
        get length() { return records.size; },
        getItem: k => records.get(k) ?? null, setItem: (k,v) => { records.set(k,v); },
        removeItem: k => { records.delete(k); }, clear: () => records.clear(),
        key: index => [...records.keys()][index] ?? null,
      };
      const save = new PlayerSave(storage);
      const player = save.load();
      assert.deepEqual(player.run.door, old[i]);
      assert.deepEqual(player.run.stations, priorRun.stations);
      save.write(player);
      assert.deepEqual(save.load().run.door, old[i]);
    }
    console.log(JSON.stringify({city, level:i+1, mode, seconds:last.time, skipped, purchases}));
  }
}
