import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { GameSession } from '../../src/game/GameSession';
import type { World } from '../../src/game/World';
import { levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { PlayerSave } from '../../src/storage/PlayerSave';
import { AcquisitionEvents } from '../../src/platform/attribution/AcquisitionEvents';
import { AppsFlyerAttribution, type AppsFlyerBridge } from '../../src/platform/attribution/AppsFlyerAttribution';
import { bindGameMilestones } from '../../src/platform/attribution/GameMilestones';
import { WEB_PRIVACY_STATE } from '../../src/platform/privacy/PrivacyGate';

const playerKey = 'get-them-out:player';
const rings = (amount: number) => new BigNumber().set(amount).toSaveString();
/** A save about to finish the level: every station at max level and the finish price in the wallet. */
function finishable(levelIndex: number) {
  const level = levels[levelIndex];
  return { levelIndex, rings: rings(level.finishPrice), run: { stations: level.stations.map(() => level.maxStationLevel), upgrades: [],
    door: { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 } } };
}

type Event = { eventName: string; eventValue: Record<string, string | number | boolean> };
function fixture(saved: Record<string, unknown> = {}) {
  const records = new Map<string, string>();
  const calls: Event[] = [];
  let failKey = '', failures = 0, reloads = 0, refusedEvent = '', refused = 0, refuseTutorialAcknowledgement = false;
  const storage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem(key: string, value: string) {
      if (failures && key.includes(failKey)) { failures--; throw Error('storage unavailable'); }
      if (refused && key === 'af.outbox.v2' && JSON.parse(value).pending.some((row: any) => row.payload.eventName === refusedEvent)) {
        refused--; throw Error('event capture unavailable');
      }
      if (refuseTutorialAcknowledgement && key.includes(':ua:') && JSON.parse(value).tutorial === true) {
        refuseTutorialAcknowledgement = false; throw Error('source acknowledgement unavailable');
      }
      records.set(key, value);
    },
  } as Storage;
  records.set(playerKey, JSON.stringify({ version: 3, run: new LevelRun(levels[0]).snapshot(), ...saved }));
  Object.assign(globalThis, { localStorage: storage, window: new EventTarget(), document: new EventTarget(),
    location: { reload() { reloads++; } } });
  const bridge: AppsFlyerBridge = {
    async initSDK() {}, async startSDK() {}, enableTCFDataCollection() {}, setCustomerUserId() {},
    async logEvent(event) { calls.push(JSON.parse(JSON.stringify(event))); }, logAdRevenue() {},
    async validateAndLogInAppPurchaseV2() { throw Error('No purchases in milestone fixtures'); },
  };
  const privacy = { ...WEB_PRIVACY_STATE, thirdPartySdkStartupAllowed: true };
  const makeAttribution = () => new AppsFlyerAttribution({
    config: { enabled: true, disabledReason: null, devKey: 'fixture', iosAppId: '', debug: false, receiptValidationSandbox: false, attWaitSeconds: 10 },
    platform: 'android', customerUserId: 'install', storage, storageKey: 'af', bridge,
    privacy: { ready: Promise.resolve(privacy), showPrivacyOptions: async () => privacy },
    logger: { info() {}, warn() {} },
  });
  const save = new PlayerSave();
  // The members the session uses on the world.
  const world = { gate: { manualAngle: 0 }, stations: 0, updateUpgrades() {},
    startRun(session: GameSession) { this.stations = session.run.stationLevels.length; },
    stationCredit() { return new Array<number>(this.stations).fill(0); } };
  let attribution = makeAttribution();
  const makeGame = () => {
    const game = new GameSession(save, world as unknown as World);
    bindGameMilestones(game, new AcquisitionEvents('install', attribution, storage));
    return game;
  };
  const drain = async () => {
    await attribution.started;
    for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
  };
  return { calls, save, world, makeGame, drain, records,
    events: (name: string) => calls.filter(row => row.eventName === name).map(row => row.eventValue),
    fail(key: string, count = 1) { failKey = key; failures = count; },
    refuseEvent(name: string) { refusedEvent = name; refused = 1; },
    refuseTutorialAcknowledgement() { refuseTutorialAcknowledgement = true; },
    get reloads() { return reloads; },
    relaunch() { attribution.dispose(); attribution = makeAttribution(); return makeGame(); },
    dispose() { attribution.dispose(); },
  };
}

/** Plays a level to the point where it can be finished. */
function maxOut(game: GameSession) {
  for (let i = 0; i < game.level.stations.length; i++) {
    for (let cost = game.run.stationCost(i); cost; cost = game.run.stationCost(i)) {
      game.wallet.earn(cost);
      assert.equal(game.buyStation(i), true);
    }
  }
  game.wallet.earn(game.run.finishPrice);
}

test('a finished level reports the level reached, once across replays and relaunch', async () => {
  const h = fixture({ ...finishable(0), rings: '0', crankHintDone: true });
  let game = h.makeGame();
  assert.equal(game.finishLevel(), false);
  await h.drain(); assert.deepEqual(h.events('progress'), []);
  game.wallet.earn(game.run.finishPrice);
  h.fail(playerKey);
  assert.throws(() => game.finishLevel());
  await h.drain(); assert.deepEqual(h.events('progress'), []);
  assert.equal(game.finishLevel(), true);
  // The milestone is delivered while the victory card is still open.
  assert.equal(h.reloads, 0);
  await h.drain();
  assert.deepEqual(h.events('progress'), [{ level_number: 2, level_name: 'level_2', af_level: 2 }]);
  assert.deepEqual(h.events('af_level_achieved'), [{ level_number: 2, level_name: 'level_2', af_level: 2 }]);
  assert.equal(game.finishLevel(), false);
  game.onMilestone?.();
  game.continueToNextLevel();
  assert.equal(h.reloads, 0);
  assert.equal(game.levelIndex, 1);
  game.onMilestone?.();
  await h.drain(); assert.equal(h.events('progress').length, 1);
  maxOut(game);
  assert.equal(game.finishLevel(), true);
  await h.drain();
  assert.deepEqual(h.events('progress')[1], { level_number: 3, level_name: 'level_3', af_level: 3 });
  game.destroy(); game = h.relaunch(); await h.drain();
  assert.equal(game.levelIndex, 2);
  assert.equal(h.events('progress').length, 2);
  game.destroy(); h.dispose();
});

test('the first turn of the wheel sends its named tutorial step and finishes the tutorial, once through the SDK boundary', async () => {
  const h = fixture();
  let game = h.makeGame();
  h.world.gate.manualAngle = 1;
  game.tick(.1); await h.drain(); assert.deepEqual(h.events('tutorial'), []);
  h.world.gate.manualAngle = 1.01;
  game.tick(.1); await h.drain();
  assert.deepEqual(h.events('tutorial'), [{ step: 1, step_name: 'turn_wheel' }]);
  assert.deepEqual(h.events('tutorial_finish'), [{ step: 1, step_name: 'turn_wheel' }]);
  assert.equal(h.events('af_tutorial_completion').length, 0);
  assert.equal(h.save.load().crankHintDone, true);
  game.destroy(); game = h.relaunch(); game.tick(10); await h.drain();
  assert.equal(h.events('tutorial').length, 1);
  assert.equal(h.events('tutorial_finish').length, 1);
  // Replaying a fresh run on this installation does not reset attribution history.
  game.destroy();
  h.records.set(playerKey, JSON.stringify({ version: 3, run: new LevelRun(levels[0]).snapshot() }));
  game = h.relaunch();
  assert.equal(game.data.crankHintDone, false);
  game.tick(.1); await h.drain();
  assert.equal(game.data.crankHintDone, true);
  assert.equal(h.events('tutorial').length, 1);
  assert.equal(h.events('tutorial_finish').length, 1);
  game.destroy(); h.dispose();
});

test('a refused tutorial enqueue recovers the saved wheel turn on relaunch', async () => {
  const h = fixture();
  let game = h.makeGame();
  const warn = console.warn;
  console.warn = () => {};
  try {
    h.fail('af.outbox.v2');
    h.world.gate.manualAngle = 1.01;
    game.tick(.1); await h.drain();
    assert.deepEqual(h.events('tutorial'), []);
    game.destroy(); game = h.relaunch(); await h.drain();
    assert.deepEqual(h.events('tutorial'), [{ step: 1, step_name: 'turn_wheel' }]);
    assert.deepEqual(h.events('tutorial_finish'), [{ step: 1, step_name: 'turn_wheel' }]);
  } finally { console.warn = warn; game.destroy(); h.dispose(); }
});

test('a wheel turned before this install was observed is not backfilled as a new tutorial action', async () => {
  const h = fixture({ crankHintDone: true });
  let game = h.makeGame();
  await h.drain(); assert.deepEqual(h.events('tutorial'), []);
  assert.deepEqual(h.events('tutorial_finish'), []);
  game.destroy(); game = h.relaunch(); game.tick(10); await h.drain();
  assert.deepEqual(h.events('tutorial'), []);
  assert.deepEqual(h.events('tutorial_finish'), []);
  game.destroy(); h.dispose();
});

test('the tutorial and its finish retry independently without resending the accepted event', async () => {
  for (const refused of ['tutorial', 'tutorial_finish']) {
    const h = fixture();
    let game = h.makeGame();
    const warn = console.warn;
    console.warn = () => {};
    try {
      h.refuseEvent(refused);
      h.world.gate.manualAngle = 1.01; game.tick(.1); await h.drain();
      assert.equal(h.events('tutorial').length, refused === 'tutorial' ? 0 : 1);
      assert.equal(h.events('tutorial_finish').length, refused === 'tutorial_finish' ? 0 : 1);
      game.destroy(); game = h.relaunch(); await h.drain();
      assert.deepEqual(h.events('tutorial'), [{ step: 1, step_name: 'turn_wheel' }]);
      assert.deepEqual(h.events('tutorial_finish'), [{ step: 1, step_name: 'turn_wheel' }]);
      game.onMilestone?.(); game.destroy(); game = h.relaunch(); await h.drain();
      assert.equal(h.events('tutorial').length, 1); assert.equal(h.events('tutorial_finish').length, 1);
    } finally { console.warn = warn; game.destroy(); h.dispose(); }
  }
});

test('a failed source acknowledgement reuses both event receipts and the original internal ordinal', async () => {
  const h = fixture({ analytics: {
    version: 1, trackingStarted: true, features: [], tutorial: { turn_wheel: { step: 4, started: true, complete: false } },
    nextTutorialStep: 5, highestLevel: 1, pending: [],
  } });
  let game = h.makeGame();
  const warn = console.warn; console.warn = () => {};
  try {
    h.refuseTutorialAcknowledgement();
    h.world.gate.manualAngle = 1.01; game.tick(.1); await h.drain();
    assert.deepEqual(h.events('tutorial'), [{ step: 4, step_name: 'turn_wheel' }]);
    assert.deepEqual(h.events('tutorial_finish'), [{ step: 4, step_name: 'turn_wheel' }]);
    game.destroy(); game = h.relaunch(); await h.drain();
    assert.equal(h.events('tutorial').length, 1); assert.equal(h.events('tutorial_finish').length, 1);
  } finally { console.warn = warn; game.destroy(); h.dispose(); }
});

test('a failed milestone capture cannot interrupt a finished level, and the level is reported on relaunch', async () => {
  const h = fixture({ ...finishable(0), crankHintDone: true });
  let game = h.makeGame();
  const warn = console.warn;
  console.warn = () => {};
  try {
    await h.drain();
    h.fail(':ua:');
    assert.equal(game.finishLevel(), true);
    assert.equal(h.save.load().levelIndex, 1);
    game.destroy(); game = h.relaunch(); await h.drain();
    assert.deepEqual(h.events('progress'), [{ level_number: 2, level_name: 'level_2', af_level: 2 }]);
  } finally { console.warn = warn; game.destroy(); h.dispose(); }
});

test('attribution history from the two-step tutorial does not backfill a finish, and an unfinished one finishes with the wheel', async () => {
  // Both old steps were reported one by one, before whole-tutorial completion was tracked.
  const old = fixture({ crankHintDone: true });
  old.records.set('get-them-out:ua:install', JSON.stringify({ tutorialInitialized: true,
    tutorialSteps: { turn_wheel: 1, first_promotion: 2 }, tutorial: false }));
  let game = old.makeGame(); await old.drain();
  assert.deepEqual(old.events('tutorial'), []); assert.deepEqual(old.events('tutorial_finish'), []);
  game.destroy(); game = old.relaunch(); await old.drain();
  assert.deepEqual(old.events('tutorial_finish'), []);
  game.destroy(); old.dispose();

  // The wheel was reported and the promotion step, which used to finish the tutorial, never happened.
  const waiting = fixture({ crankHintDone: true });
  waiting.records.set('get-them-out:ua:install', JSON.stringify({ tutorialInitialized: true, tutorialFinishInitialized: true,
    tutorialSteps: { turn_wheel: 1 }, tutorial: false }));
  game = waiting.makeGame(); await waiting.drain();
  assert.deepEqual(waiting.events('tutorial'), []);
  assert.deepEqual(waiting.events('tutorial_finish'), [{ step: 1, step_name: 'turn_wheel' }]);
  game.destroy(); game = waiting.relaunch(); await waiting.drain();
  assert.equal(waiting.events('tutorial_finish').length, 1);
  game.destroy(); waiting.dispose();
});
