import { GameSession } from '../../src/game/GameSession';
import { PlayerSave } from '../../src/storage/PlayerSave';
import type { World } from '../../src/game/World';
import type { AnalyticsEvents } from '../../src/analytics/AnalyticsEvents';
import type { RecordedAnalyticsEvent } from '../../src/analytics/RockbiteAnalytics';
import { analyticsAmount } from '../../src/analytics/AnalyticsAmount';
import { gameContext } from '../../src/analytics/GameContext';
import { fareForPassenger } from '../../src/game/economy/PassengerFares';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import type { Walker } from '../../src/game/crowd/DoorTraffic';
import type { RunSnapshot } from '../../src/game/economy/types';

/** BigNumber save text for a plain number, the form the save holds rings in. */
export const ringsText = (rings: number | BigNumber) => new BigNumber().set(rings).toSaveString();
export const amount = (rings: number) => new BigNumber().set(rings);
/** An amount as a plain number, with BigNumber float noise rounded away. */
export const plain = analyticsAmount;

/** A walker sent by a station, as the door reports it. */
export const walker = (station = 0, weight = 1) => ({ station, weight }) as Walker;

/** In session-only tests, dispatch the synthetic walker and immediately cross the exit. */
export function admit(game: GameSession, x: number, z: number, fling: boolean, person: Walker) {
  const fare = BigNumber.pool();
  try {
    fareForPassenger(game.run.stationValue(person.station) ?? BigNumber.ZERO, fling ? game.run.flingPay : 1, fare);
    game.admit(x, z, fling, person, fare.mul(game.doorIncomeMultiplier).mul(person.weight));
  } finally { fare.free(); }
}

/** The run of a level with every station at max level, ready to be finished. */
export function maxedRun(levelIndex: number): RunSnapshot {
  const level = levels[levelIndex];
  return { stations: level.stations.map(() => level.maxStationLevel), upgrades: [], door: { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 } };
}

/**
 * The members the session uses on the world, from "The seam between session
 * and world" in docs/eatventure-plan/architecture.md.
 */
function fakeWorld() {
  return {
    gate: { manualAngle: 0 },
    /** Calls to `updateUpgrades`. */
    upgraded: 0,
    /**
     * What the stations report for the save. As in the real world, they start out
     * holding the walkers the save gives them, and keep them until a test says otherwise.
     */
    held: [] as number[],
    startRun(session: GameSession) { this.restorePassengers(session); },
    restorePassengers(session: GameSession) { this.held = [...session.data.stationCredit]; },
    updateUpgrades() { this.upgraded++; },
    stationCredit() { return [...this.held]; },
  };
}

/**
 * A session on a fake world and an in-memory save. `saved` is written first, as a
 * version 3 save at the start of its level unless it says otherwise.
 */
export function analyticsFixture(saved?: Record<string, unknown>, bind = true) {
  const key = 'get-them-out:player', store = new Map<string, string>();
  if (saved) {
    const level = levels[saved.levelIndex as number] ?? levels[0];
    store.set(key, JSON.stringify({ version: 3, wheelCatalog: 1, run: new LevelRun(level).snapshot(), ...saved }));
  }
  const controls = { failingSave: false, accepting: true, sequence: 0, isPayer: 0, reloads: 0 };
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, value: string) => {
      if (controls.failingSave) throw Error('quota');
      store.set(k, value);
    } }, window: new EventTarget(), document: new EventTarget(), location: { reload() { controls.reloads++; } },
  });
  const world = fakeWorld();
  const rows = new Map<string, RecordedAnalyticsEvent>();
  let game: GameSession;
  const events: AnalyticsEvents = {
    capture(name, params = {}, id, time = 123456) {
      return { eventClientId: id ?? 'event-' + ++controls.sequence, name, time,
        params: { session_id: 'origin-session', is_payer: controls.isPayer, local_time: '1970-01-01 00:02:03',
          ...gameContext(game), ...structuredClone(params) } };
    },
    deliver(event) {
      if (!controls.accepting) return false;
      rows.set(event.eventClientId, structuredClone(event));
      return true;
    },
  };
  const reload = (enable = true) => {
    game = new GameSession(new PlayerSave(), world as unknown as World);
    if (enable) game.bindAnalytics(events);
    return game;
  };
  reload(bind);
  return { get game() { return game; }, world, controls, rows, reload, store,
    events: (name: string) => [...rows.values()].filter(row => row.name === name),
    persisted: () => JSON.parse(store.get(key)!),
  };
}
