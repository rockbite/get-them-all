/** Print the same integer offer used by the live station card. All four input indices start at one. */
import { levelForCity } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';

const args = process.argv.slice(2), [city, level, station, rank] = args.map(Number);
if (args.length < 4 || args.length > 5 || ![city, level, station, rank].every(x => Number.isSafeInteger(x) && x > 0) ||
    (args[4] !== undefined && args[4] !== '--all-shop')) throw Error('Use CITY LEVEL STATION RANK [--all-shop]');
const def = levelForCity(level - 1, city), base = new LevelRun(def);
if (station > def.stations.length || rank > def.maxStationLevel) throw Error('Station or rank exceeds this venue');
const state = base.snapshot();
for (let i = 0; i < station; i++) state.stations[i] = i + 1 === station ? rank : 1;
if (args[4]) state.upgrades = def.upgrades.map(u => u.id);
const run = new LevelRun(def, state), quote = run.stationQuoteAt(station - 1, rank);
console.log(JSON.stringify({ city, level, station, rank, openStations: station, allShop: !!args[4], walkers: quote.walkers,
  seconds: quote.seconds, ringsPerWalker: quote.ringsPerWalker.toIntegerString() }, null, 2));
