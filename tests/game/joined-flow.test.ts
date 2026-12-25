import test from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from '../../src/game/GameSession';
import { BigNumber } from '../../src/game-data/BigNumber';
import { World } from '../../src/game/World';
import { startingCredit } from '../../src/game/economy/LevelDef';
import { levels } from '../../src/game/economy/Balance';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { PlayerSave, SAVE_KEY } from '../../src/storage/PlayerSave';
import { playerSaveKey } from '../../src/storage/playerSaveScope';
import { migratePlayerSave } from '../../src/storage/migratePlayerSave';
import { EventSaveStore } from '../../src/lte/save/EventSaveStore';
import { tutorialFeatures } from '../../src/tutorial/FirstVisitTutorial';
import { plain } from './analyticsFixture';

const tick = 1 / 60;

/** The parts of a browser the session uses: storage, page events and reload. */
function browser() {
  const store = new Map<string, string>(), state = { reloads: 0 };
  Object.assign(globalThis, {
    localStorage: {
      get length() { return store.size; },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    },
    window: new EventTarget(), document: new EventTarget(), location: { reload() { state.reloads++; } },
  });
  return { state, saved: () => JSON.parse(store.get('get-them-out:player')!) };
}

/** The game as main.ts joins it: the session on the real world, loaded from the save. */
function boot() {
  const world = new World(readSettings(preferred));
  const game = new GameSession(new PlayerSave(), world);
  return { world, game };
}

test('crowd catch-up yields after a whole tick and clears pending ticks when the game pauses', () => {
  browser();
  const { world, game } = boot();
  const tickGame = game.tick.bind(game);
  let steps = 0;
  game.tick = dt => { steps++; tickGame(dt); };
  try {
    world.update(3 * tick, 0);
    assert.equal(steps, 1);
    world.update(0);
    assert.equal(steps, 3);
    world.update(3 * tick, 0);
    assert.equal(steps, 4);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    world.update(tick);
    assert.equal(steps, 4);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    world.update(tick);
    assert.equal(steps, 5);
  } finally { world.dispose(); }
});

/** Runs the world for whole seconds. `hand` cranks the door on every step. */
function play(world: World, seconds: number, hand: boolean, eachSecond?: () => boolean | void) {
  for (let second = 0; second < seconds; second++) {
    for (let step = 0; step < 60; step++) {
      if (hand) world.crank(1, tick);
      world.update(tick);
    }
    if (eachSecond?.()) return;
  }
}

test('a new player plays the first level through: walkers pay at the door, purchases land, quests pay, and the next level loads', () => {
  const page = browser();
  const { world, game } = boot();
  const [first, second] = levels;

  // A new save starts the first level with its one station open and the quest visible.
  assert.equal(game.levelIndex, 0);
  assert.deepEqual(game.run.stationLevels, first.stations.map((_, i) => i === 0 ? 1 : 0));
  assert.equal(world.stations!.count, first.stations.length);
  assert.equal(plain(game.wallet.rings), 0);
  for (const feature of tutorialFeatures) assert.equal(game.tutorial.isShowing(feature), feature === 'quests', feature);

  // Walkers come out of the station, the hand turns the door, and each one pays the station's value.
  const rewards = new BigNumber();
  let steps = 0;
  const batch = game.run.outingCount(0), period = game.run.outingSeconds(0), initialWalkers = world.stationCredit()[0];
  game.onReward = (_x, _z, amount) => {
    rewards.add(amount);
    // The session can save in the middle of an admission, when the walker reveals a HUD part. The walker
    // being paid is no longer on its way then: held, on the way and admitted are all the station has made.
    const made = game.data.levelAdmitted + world.stationCredit()[0];
    assert.ok(Math.abs(made - initialWalkers - batch * Math.floor(steps * tick / period + 1e-10)) < 1e-6, `${made} walkers are accounted for after ${steps} steps`);
  };
  while (game.data.admitted < 10 && steps < 90 * 60) {
    world.crank(1, tick);
    steps++;
    world.update(tick);
  }
  assert.ok(game.data.admitted >= 10, `the door admitted ${game.data.admitted} walkers in 90 seconds`);
  // Later checks run through purchases, which change the rate.
  game.onReward = (_x, _z, amount) => { rewards.add(amount); };
  const expected = new BigNumber().set(game.run.stationValue(0)).mul(game.data.admitted);
  assert.equal(game.wallet.rings.compareTo(expected), 0);
  assert.equal(rewards.compareTo(expected), 0);
  assert.equal(game.data.levelAdmitted, game.data.admitted);
  // The station hint follows affordability. The door panel waits for the quest claim.
  assert.equal(game.tutorial.isShowing('upgrade-dock'), false);
  play(world, 5, true, () => game.tutorial.isShowing('station-hint'));
  assert.equal(game.tutorial.isShowing('station-hint'), true);
  assert.equal(game.tutorial.isShowing('quests'), true);
  // The admission quest waits for the player to collect it.
  play(world, 1, true);
  assert.deepEqual(game.data.questsClaimed, []);
  assert.equal(game.claimQuest(game.quests.active()[0]), true);
  assert.deepEqual(game.data.questsClaimed, ['admit']);
  assert.equal(game.tutorial.isShowing('upgrade-dock'), true);
  assert.equal(game.data.gems.toSaveString(), '1e0');

  // Buying a station level, door upgrades and a list entry.
  const afterPurchase = new BigNumber().set(game.wallet.rings).sub(game.run.stationCost(0)!);
  assert.equal(game.buyStation(0), true);
  assert.deepEqual(game.run.stationLevels, [2]);
  assert.equal(game.wallet.rings.compareTo(afterPurchase), 0);
  assert.equal(game.tutorial.isShowing('station-hint'), false);
  assert.equal(game.tutorial.isShowing('quests'), true);
  assert.equal(game.buyDoor('motor'), false, 'the motor is offered after the gear');
  play(world, 120, true, () => game.wallet.canAfford(game.run.doorPrice('gear')));
  const [gear] = game.quests.active();
  assert.equal(gear.id, 'first-gear');
  assert.equal(game.claimQuest(gear), false);
  assert.equal(game.buyDoor('gear'), true);
  assert.equal(game.claimQuest(gear), true);
  const [rings] = game.quests.active();
  assert.equal(rings.id, 'reach-rings');
  play(world, 120, true, () => game.wallet.canAfford(game.run.doorPrice('motor')));
  assert.equal(game.buyDoor('motor'), true);
  assert.equal(game.claimQuest(rings), false);
  assert.deepEqual([game.run.door.gear, game.run.door.motor], [1, 1]);
  assert.deepEqual(page.saved().run, { stations: [2], upgrades: [], door: { gear: 1, flywheel: 0, motor: 1, size: 0, blade: 0 } });

  // With a motor the door admits people with nobody cranking.
  // The first motor level is slow: a wing takes about 40 seconds to carry its walkers round to the exit.
  const byHand = game.data.admitted;
  play(world, 120, false, () => game.data.admitted > byHand);
  assert.ok(game.data.admitted > byHand, 'the motor admitted nobody in two minutes');

  // Play on to the end of the level: every station to its top level, then the finish price.
  const upgrade = first.upgrades[0];
  play(world, 900, true, () => {
    // The player reaches the upgrade list through its button, so not before the button shows.
    if (game.tutorial.isShowing('general-upgrades')) game.buyUpgrade(upgrade.id);
    while (game.buyStation(0));
    if (game.quests.active()[0] === rings && game.claimQuest(rings)) {
      assert.ok(game.run.stationLevels[0] < first.maxStationLevel);
      assert.equal(game.quests.active()[0].id, 'finish');
    }
    return game.run.stationsMaxed && game.wallet.canAfford(game.run.finishPrice);
  });
  assert.equal(game.run.stationsMaxed, true, `station A reached level ${game.run.stationLevels[0]} of ${first.maxStationLevel}`);
  assert.equal(game.run.has(upgrade.id), true);
  assert.equal(game.tutorial.isShowing('general-upgrades'), true);
  assert.equal(game.tutorial.isShowing('gems'), true);
  assert.equal(game.tutorial.isShowing('income-boost'), true);
  assert.equal(game.quests.finishReady, true);
  assert.equal(game.quests.active()[0].id, 'finish');

  const dispatched = world.plazaSnapshot().queued.reduce((sum, n) => sum + n, 0);
  const admittedBefore = game.data.admitted, heldAtStations = world.stations!.snapshot();
  assert.ok(game.drainingLevel);
  play(world, 120, false, () => world.liveWalkerCount() === 0 && world.plaza!.held === 0);
  assert.equal(world.liveWalkerCount(), 0);
  assert.equal(game.data.admitted, admittedBefore + dispatched);
  assert.deepEqual(world.stations!.snapshot(), heldAtStations);
  assert.equal(game.finishLevel(), true);
  assert.equal(game.levelFinished, true);
  // The world keeps running behind the level-complete dialog. Nothing it does reaches the save.
  play(world, 3, true);
  const saved = page.saved();
  assert.deepEqual([saved.levelIndex, saved.rings, saved.levelAdmitted, saved.questsClaimed], [1, '0', 0, []]);
  assert.deepEqual(saved.run.stations, second.stations.map((_, i) => i === 0 ? 1 : 0));
  assert.deepEqual(saved.stationCredit, startingCredit(second));
  game.continueToNextLevel();
  assert.equal(page.state.reloads, 0);
  // The same world now plays the second level and admits walkers at its fares.
  assert.equal(game.levelIndex, 1);
  assert.equal(world.stations!.count, second.stations.length);
  assert.deepEqual(game.run.stationLevels, second.stations.map((_, i) => i === 0 ? 1 : 0));
  assert.equal(plain(game.wallet.rings), 0);
  assert.ok(game.data.gems.compareToNumber(3) >= 0, 'gems carry over to the next level');
  assert.equal(game.tutorial.isShowing('upgrade-dock'), true);
  assert.equal(game.tutorial.isShowing('income-boost'), true);
  assert.equal(game.tutorial.isShowing('station-hint'), false);
  play(world, 90, true, () => game.data.levelAdmitted >= 5);
  assert.ok(game.data.levelAdmitted >= 5, `level 2 admitted ${game.data.levelAdmitted} walkers in 90 seconds`);
  const earned = new BigNumber().set(game.run.stationValue(0)).mul(game.data.levelAdmitted);
  assert.equal(game.wallet.rings.compareTo(earned), 0);
  game.destroy();
  world.dispose();
});

test('the debug reset leaves no save behind, and the next boot is a new game', () => {
  const page = browser();
  localStorage.setItem('get-them-out:dev:lte-unlocked', '1');
  localStorage.setItem('get-them-out:lte:save:p-ani:occ-1', '{}');
  localStorage.setItem('get-them-out:profile', '{"name":"Ani","avatar":"medic"}');
  localStorage.setItem('get-them-out:lte:player', 'account credential');
  migratePlayerSave(localStorage);
  const { world, game } = boot();
  const events = new EventSaveStore(localStorage);
  assert.equal(game.data.debugEventsUnlocked, true);
  game.setDebugEventsUnlocked(false);
  assert.equal(page.saved().debugEventsUnlocked, false);
  game.setDebugEventsUnlocked(true);
  assert.equal(page.saved().debugEventsUnlocked, true);
  assert.deepEqual(events.ids('p-ani'), ['occ-1']);
  assert.equal(JSON.parse(localStorage.getItem(playerSaveKey('profile'))!).name, 'Ani');
  // A feature added after reset was implemented gets the same lifecycle.
  localStorage.setItem(playerSaveKey('future-feature:checkpoint'), '1');
  play(world, 30, true);
  assert.ok(game.data.admitted > 0);
  // What main.ts does for the console's reset: stop the session, clear the save.
  game.destroy();
  new PlayerSave().reset();
  game.flush(); // A second tab with a pre-reset session could still handle pagehide.
  assert.equal(localStorage.getItem(SAVE_KEY), null);
  assert.deepEqual(events.ids('p-ani'), []);
  assert.equal(localStorage.getItem(playerSaveKey('future-feature:checkpoint')), null);
  assert.equal(localStorage.getItem(playerSaveKey('profile')), null);
  assert.equal(localStorage.getItem('get-them-out:lte:player'), 'account credential');
  migratePlayerSave(localStorage);
  world.dispose();
  const fresh = boot();
  assert.equal(fresh.game.data.debugEventsUnlocked, false);
  assert.deepEqual(events.ids('p-ani'), []);
  assert.equal(fresh.game.data.admitted, 0);
  assert.equal(plain(fresh.game.wallet.rings), 0);
  assert.equal(page.saved().levelIndex, 0);
  fresh.game.destroy();
  fresh.world.dispose();
});
