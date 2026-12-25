import assert from 'node:assert/strict';
import { GameSession } from '../../src/game/GameSession';
import { World } from '../../src/game/World';
import { PlayerSave, SAVE_KEY } from '../../src/storage/PlayerSave';
import { levelForCity } from '../../src/game/economy/Balance';
import { startingCredit } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import type { ManagerProgress } from '../../src/game/managers/ManagerEconomy';
import { readSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';
import { priceOf, type Purchase } from './purchases';

/** Slow control. Use the identical buyer with the real scene, walking routes, wheel and session. */
export function playPhysical(
  city: number,
  venues: number,
  managers: ManagerProgress,
  random: () => number,
  nextPurchase: (run: LevelRun) => Purchase,
  alwaysCrank: boolean,
  airport100: boolean
) {
  let elapsed = 0;
  const now = Date.now,
    rng = Math.random;
  Date.now = () => 1_800_000_000_000 + Math.round(elapsed * 1000);
  Math.random = random;
  const storage = new Map<string, string>();
  let paidPassengers = 0;
  let paidRings: string | undefined;
  const levelIndex = airport100 ? 6 : 0,
    def = levelForCity(levelIndex, city);
  const run = new LevelRun(def).snapshot();
  storage.set(
    SAVE_KEY,
    JSON.stringify({
      version: 3,
      wheelCatalog: 1,
      venueLayout: 'itinerary',
      location: city - 1,
      levelIndex,
      run,
      stationCreditUnit: 'passengers',
      stationCredit: startingCredit(def),
      rings: '0',
      levelSpentRings: '0',
      levelPeakRings: '0',
      gems: '0',
      managers,
      managerGiftBoxes: [],
    })
  );
  Object.assign(globalThis, {
    window: new EventTarget(),
    document: new EventTarget(),
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, val: string) => storage.set(key, val),
    },
  });
  const world = new World(readSettings(preferred));
  world.resize(390, 844, 844);
  const session = new GameSession(new PlayerSave(), world),
    times = [];
  assert.equal(session.data.location + 1, city);
  assert.deepEqual(session.data.managers, managers);
  try {
    for (let i = 0; i < venues; i++) {
      const start = elapsed;
      let target = nextPurchase(session.run);
      for (let frame = 0; ; frame++) {
        elapsed += 1 / 60;
        if (elapsed - start > 10 * 86400) throw Error('Physical venue stalled');
        if (!session.run.door.motor || alwaysCrank) world.crank((2 * Math.PI * 0.25) / 60, 1 / 60);
        world.update(1 / 60);
        if (airport100) {
          if (session.data.levelAdmitted >= 100) break;
          continue;
        }
        if (frame % 8) continue;
        let done = false;
        while (session.wallet.canAfford(priceOf(session.run, target))) {
          if (target.kind === 'finish') {
            assert(session.finishLevel());
            done = true;
            break;
          }
          assert(
            target.kind === 'station'
              ? session.buyStation(target.station)
              : target.kind === 'upgrade'
                ? session.buyUpgrade(target.id)
                : session.buyDoor(target.id)
          );
          target = nextPurchase(session.run);
        }
        if (done) break;
      }
      if (airport100) {
        paidPassengers = session.data.levelAdmitted;
        paidRings = session.wallet.toSave();
      }
      times.push(Math.round(elapsed - start));
      if (i + 1 < venues) session.continueToNextLevel();
    }
  } finally {
    session.destroy();
    world.dispose();
    Date.now = now;
    Math.random = rng;
  }
  return { times, paidPassengers, paidRings };
}
