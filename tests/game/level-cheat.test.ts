import assert from 'node:assert/strict';
import test from 'node:test';
import { CheatCommandRegistry } from '../../src/debug/CheatCommandRegistry';
import { registerLevelCheats } from '../../src/debug/LevelCheats';
import type { GameSession } from '../../src/game/GameSession';
import { BigNumber } from '../../src/game-data/BigNumber';
import { tutorialFeatures } from '../../src/tutorial/FirstVisitTutorial';
import { admit, analyticsFixture, walker } from './analyticsFixture';

function level(game: GameSession, number: number) {
  const registry = new CheatCommandRegistry();
  registerLevelCheats(registry, game);
  registry.execute('level', [String(number)], {
    print: message => assert.fail(message), toggleFpsOverlay: () => false, resetSave: () => assert.fail(),
  });
}

function entry(game: GameSession) {
  return {
    venue: game.levelIndex, tutorials: tutorialFeatures.filter(id => game.tutorial.isShowing(id)),
    crank: game.data.crankHintDone, map: game.venuePreviewUnlocked, shop: game.shopUnlocked,
    managers: game.managersUnlocked, gifts: [...game.inventory.availableGifts], gear: game.run.door.gear,
    quests: game.quests.active().map(quest => [quest.id, game.questReward(quest).currency]),
  };
}

test('console level entries match the normal HUD after clearing the first three venues', () => {
  const normal = analyticsFixture();
  const expected = [entry(normal.game)];
  for (let i = 0; i < 3; i++) {
    const { game } = normal;
    while (game.inventory.openManagerGift()) {}
    game.topUpRings(BigNumber.fromSaveString('1e50'));
    normal.world.gate.manualAngle = 2;
    game.tick(1);
    admit(game, 0, 0, false, walker(0, 1000));
    for (const id of ['gear', 'flywheel', 'motor', 'size', 'blade'] as const) {
      while (game.buyDoor(id)) {}
    }
    for (let station = 0; station < game.run.stationLevels.length; station++) {
      while (game.buyStation(station)) {}
    }
    while (game.quests.active().some(quest => game.claimQuest(quest))) {}
    assert.ok(game.quests.active().some(quest => quest.id === 'finish'), game.quests.active().map(q => q.id).join(', '));
    assert.ok(game.finishLevel());
    game.continueToNextLevel();
    expected.push(entry(game));
  }
  normal.game.destroy();
  for (const [index, target] of expected.entries()) {
    const fixture = analyticsFixture();
    level(fixture.game, index + 1);
    assert.deepEqual(entry(fixture.game), target);
    fixture.game.destroy();
    assert.deepEqual(entry(fixture.reload()), target);
    fixture.game.destroy();
  }
});

test('rewinding restores opening hints and locks without losing cards or duplicating skipped rewards', () => {
  const fixture = analyticsFixture();
  const { game } = fixture;
  game.tutorial.recordEventStationWake();
  game.creditCurrency('gems', new BigNumber('125'));
  level(game, 4);
  const roster = structuredClone(game.data.managers);
  const cash = game.data.cash.toSaveString();
  assert.deepEqual(game.inventory.availableGifts, [1, 2]);
  assert.ok(game.managersUnlocked);
  game.setDebugEventsUnlocked(true);
  const before = game.tutorial.revision;
  level(game, 1);
  assert.ok(game.tutorial.revision > before);
  assert.deepEqual(entry(game).tutorials, ['quests']);
  assert.equal(game.data.crankHintDone, false);
  assert.equal(game.managersUnlocked, false);
  assert.equal(game.inventory.openManagerGift(), undefined);
  assert.equal(game.data.debugEventsUnlocked, false);
  assert.equal(game.data.tutorials.eventStationWakes, 1);
  admit(game, 0, 0, false, walker(0, 3));
  assert.ok(game.claimQuest(game.quests.active()[0]));
  assert.ok(game.tutorial.isShowing('upgrade-dock'));
  level(game, 3);
  assert.deepEqual(game.inventory.availableGifts, []);
  level(game, 4);
  assert.deepEqual(game.data.managers, roster);
  assert.equal(game.data.cash.toSaveString(), cash);
  assert.deepEqual(game.inventory.availableGifts, [1, 2]);
  game.destroy();
});

test('a refused level jump leaves the current run, tutorial and inventory intact', () => {
  const f = analyticsFixture();
  const before = entry(f.game), revision = f.game.tutorial.revision;
  f.controls.failingSave = true;
  assert.throws(() => level(f.game, 4), /quota/);
  assert.deepEqual(entry(f.game), before);
  assert.equal(f.game.tutorial.revision, revision);
  assert.deepEqual(f.game.data.managers, {});
  assert.equal(f.game.data.cash.toSaveString(), '0');
  f.controls.failingSave = false;
  f.game.destroy();
});

test('level one of a later city keeps the campaign features already introduced', () => {
  const f = analyticsFixture({ location: 1, levelIndex: 4, managers: {}, managerGiftBoxes: [0] });
  level(f.game, 1);
  assert.equal(f.game.data.location, 1);
  for (const id of ['upgrade-dock', 'general-upgrades', 'income-boost', 'balloon-offer'] as const) {
    assert.ok(f.game.tutorial.isShowing(id), id);
  }
  assert.ok(f.game.data.crankHintDone);
  assert.deepEqual(f.game.inventory.availableGifts, [0]);
  assert.ok(f.game.inventory.openManagerGift());
  f.game.destroy();
});
