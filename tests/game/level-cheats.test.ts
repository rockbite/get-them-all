import assert from 'node:assert/strict';
import test from 'node:test';
import { CheatCommandRegistry } from '../../src/debug/CheatCommandRegistry';
import { registerLevelCheats } from '../../src/debug/LevelCheats';
import { GameSession } from '../../src/game/GameSession';
import { World } from '../../src/game/World';
import { PlayerSave } from '../../src/storage/PlayerSave';
import { levels } from '../../src/game/economy/Balance';
import { analyticsFixture } from './analyticsFixture';

function consoleFor(game: GameSession) {
  const registry = new CheatCommandRegistry();
  registerLevelCheats(registry, game);
  const errors: string[] = [];
  return {
    errors,
    type(line: string) {
      const [name, ...args] = line.split(/\s+/);
      registry.execute(name, args, { print(message, tone) { if (tone === 'error') errors.push(message); },
        resetSave() {}, toggleFpsOverlay: () => false });
    },
  };
}

test('maxwalkers fills and frames the campaign peak from either end of the starting city and records fares once', () => {
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    window: new EventTarget(), document: new EventTarget(),
    localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) },
  });
  const world = new World(), game = new GameSession(new PlayerSave(), world);
  try {
    world.resize(390, 844, 844);
    const console = consoleFor(game);
    const peak = 50_000;
    for (const level of [1, 7]) {
      if (level !== 1) console.type('level ' + level);
      console.type('maxwalkers');
      console.type('maxwalkers');
      assert.equal(game.data.location, 0);
      assert.equal(game.levelIndex, level - 1);
      assert.equal(world.liveWalkerCount(), peak);
      const snapshot = world.plazaSnapshot();
      assert.equal(snapshot.queued[0], peak);
      assert.equal(snapshot.fares![0].reduce((n, [people]) => n + people, 0), peak);
      for (let frame = 0; frame < 4; frame++) world.update(1 / 60);
      assert.equal(world.plaza!.dense!.drawn, peak);
    }
    assert.deepEqual(console.errors, []);
  } finally { game.destroy(); world.dispose(); }
});

test('level validates the destination and starts and saves the new run in place', () => {
  const f = analyticsFixture({ gems: '7e0', rings: '9e3', levelAdmitted: 6 });
  const console = consoleFor(f.game);
  for (const line of ['level', 'level 0', 'level 1.2', 'level 2 extra', 'level 8', 'level xyz']) console.type(line);
  assert.equal(console.errors.length, 6);
  assert.equal(f.controls.reloads, 0);
  f.controls.failingSave = true;
  assert.throws(() => console.type('level 7'), /quota/);
  assert.equal(f.game.levelFinished, false);
  f.controls.failingSave = false;
  console.type('level 7');
  assert.equal(f.controls.reloads, 0);
  const next = f.game;
  assert.equal(next.level, levels[6]);
  assert.equal(next.wallet.toSave(), '0');
  assert.equal(next.data.gems.toSaveString(), '7e0');
  assert.equal(next.data.levelAdmitted, 0);
  next.destroy();
  assert.equal(f.reload(false).level, levels[6]);
});

test('gems adds to the saved balance each time a grant succeeds', () => {
  const f = analyticsFixture({ gems: '7e0' }, false);
  const console = consoleFor(f.game);
  console.type('gems extra');
  assert.equal(console.errors.length, 1);
  f.controls.failingSave = true;
  assert.throws(() => console.type('gems'), /quota/);
  assert.equal(f.game.data.gems.toSaveString(), '7e0');
  f.controls.failingSave = false;
  console.type('gems');
  console.type('gems');
  assert.equal(f.game.data.gems.compareToNumber(2007), 0);
  assert.equal(f.persisted().gems, f.game.data.gems.toSaveString());
});

test('coins tops up, persists and preserves larger balances on the last level', () => {
  const f = analyticsFixture({ levelIndex: levels.length - 1 }, false);
  const console = consoleFor(f.game);
  console.type('coins 7');
  assert.equal(console.errors.length, 1);
  assert.equal(f.game.wallet.toSave(), '0');
  f.controls.failingSave = true;
  assert.throws(() => console.type('coins'), /quota/);
  assert.equal(f.game.wallet.toSave(), '0');
  f.controls.failingSave = false;
  console.type('coins');
  const funded = f.game.wallet.toSave();
  assert.equal(f.game.wallet.canAfford(f.game.run.finishPrice), true);
  assert.equal(f.persisted().rings, funded);
  console.type('coins');
  assert.equal(f.game.wallet.toSave(), funded);
  f.game.wallet.earn(f.game.run.finishPrice);
  const larger = f.game.wallet.toSave();
  console.type('coins');
  assert.equal(f.game.wallet.toSave(), larger);
});
