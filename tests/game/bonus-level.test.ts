import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { rescueLayout, rescueLayouts } from '../../src/game/minigame/RescueLayout';
import { BonusPuzzles, bonusPuzzleAfterLevel } from '../../src/game/minigame/BonusLevel';
import { readAcceptedPuzzles } from '../../src/game/minigame/RescueProgress';
import { analyticsFixture, maxedRun } from './analyticsFixture';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { bundledBalance } from '../../src/game-data/balance/source';
import { activateBalance } from '../../src/game-data/balance/runtime';
import { diffBalance, makeArtifact } from '../../src/game-data/balance/patch';
import { prepareBalanceLaunch } from '../../src/game-data/balance/launch';

const eligibleLevels = [2, 3, 11, 12, 13, 20, 100];
const unassignedLevels = [-1, 0, 1, 2.5, NaN, Infinity];

function enable(t: TestContext) {
  const data = structuredClone(bundledBalance);
  data.puzzle.enabled = true;
  activateBalance(data);
  t.after(() => activateBalance(bundledBalance));
}

for (const flags of [false, true]) test(`bonus puzzles stay disabled in the base game even when obsolete flags are ${flags}`, t => {
  activateBalance(bundledBalance);
  remoteConfig.activate({ entries: [
    { key: 'puzzle', kind: 'flag', value: flags, test: 0, groups: [] },
    { key: 'bonus_level_enabled', kind: 'flag', value: flags, test: 0, groups: [] },
  ] }, 'player');
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  assert.equal(bundledBalance.puzzle.enabled, false);
  for (const level of [...eligibleLevels, ...unassignedLevels]) assert.equal(bonusPuzzleAfterLevel(level, []), undefined);
});

test('an activated puzzle artifact enables the next unaccepted puzzle after any level from two onward', async t => {
  t.after(() => { activateBalance(bundledBalance); remoteConfig.activate({ entries: [] }, ''); });
  remoteConfig.activate({ entries: [{ key: 'puzzle', kind: 'flag', value: false, test: 0, groups: [] }] }, 'player');
  const data = structuredClone(bundledBalance);
  data.puzzle.enabled = true;
  const artifact = await makeArtifact(diffBalance(bundledBalance, data), ['a'.repeat(64)]);
  const activate = await prepareBalanceLaunch(JSON.parse(JSON.stringify(artifact)));
  assert.equal(bonusPuzzleAfterLevel(2, []), undefined, 'preparation alone does not activate a mutation');
  activate();
  const accepted: number[] = [];
  for (const { id } of rescueLayouts) {
    for (const level of eligibleLevels) {
      const puzzle = bonusPuzzleAfterLevel(level, accepted);
      assert.equal(puzzle, id, `campaign level ${level}`);
      assert.equal(rescueLayout(puzzle).id, id, 'the offered puzzle exists');
    }
    accepted.push(id);
  }
  for (const level of eligibleLevels) assert.equal(bonusPuzzleAfterLevel(level, accepted), undefined);
  for (const level of eligibleLevels) assert.equal(bonusPuzzleAfterLevel(level, [rescueLayouts.at(-1)!.id]), undefined, 'the final puzzle ends legacy sequences too');
  for (const level of unassignedLevels) assert.equal(bonusPuzzleAfterLevel(level, []), undefined);
  (await prepareBalanceLaunch(undefined))();
  for (const level of eligibleLevels) assert.equal(bonusPuzzleAfterLevel(level, []), undefined);
});

test('unrelated mutations leave puzzles disabled and invalid puzzle values are rejected', async t => {
  t.after(() => activateBalance(bundledBalance));
  const data = structuredClone(bundledBalance);
  data.difficulty.priceMultiplier = .8;
  const artifact = await makeArtifact(diffBalance(bundledBalance, data), ['b'.repeat(64)]);
  (await prepareBalanceLaunch(artifact))();
  for (const level of eligibleLevels) assert.equal(bonusPuzzleAfterLevel(level, []), undefined);
  for (const enabled of ['true', 1, null]) assert.throws(() => diffBalance(bundledBalance, {
    ...bundledBalance, puzzle: { enabled },
  }), /scalar type/);
});

test('skips keep puzzle one; accepting saves immediately, survives reload and preserves the pending next venue', t => {
  enable(t);
  const f = analyticsFixture({ levelIndex: 1, run: maxedRun(1), rings: '1e30' }, false);
  t.after(() => f.game.destroy());
  assert.ok(f.game.finishLevel());
  const destination = f.persisted().run;
  let bonus = new BonusPuzzles(f.game.inventory);
  assert.equal(bonus.afterLevel(2), 1);
  assert.equal(bonus.afterLevel(3), 1);
  assert.equal(bonus.afterLevel(12), 1);
  assert.deepEqual(f.persisted().puzzlesAccepted, []);
  assert.equal(bonus.accept(2, 3), false, 'a stale or out-of-order ID cannot consume a puzzle');
  assert.equal(bonus.accept(1, 3), true);
  assert.deepEqual(f.persisted().puzzlesAccepted, [1]);
  assert.equal(f.persisted().gems, '0', 'acceptance needs neither a rescue nor a reward');
  assert.deepEqual(f.persisted().run, destination);
  assert.equal(bonus.accept(1, 3), false, 'double taps cannot advance twice');
  f.game.destroy();
  bonus = new BonusPuzzles(f.reload(false).inventory);
  assert.equal(bonus.afterLevel(4), 2, 'a restart before the board opens still consumes puzzle one');
  activateBalance(bundledBalance);
  assert.equal(bonus.afterLevel(4), undefined);
  assert.equal(bonus.accept(2, 4), false);
  enable(t);
  assert.equal(bonus.afterLevel(4), 2, 'changing the mutation does not reset progress');
});

test('accepting every puzzle end offers permanently, including delayed starts beyond the last campaign level', t => {
  enable(t);
  const f = analyticsFixture(undefined, false);
  t.after(() => f.game.destroy());
  const bonus = new BonusPuzzles(f.game.inventory);
  for (const { id } of rescueLayouts) {
    assert.equal(bonus.afterLevel(20 + id), id);
    assert.equal(bonus.accept(id, 20 + id), true);
  }
  for (const level of eligibleLevels) assert.equal(bonus.afterLevel(level), undefined);
  assert.equal(bonus.accept(31, 62), false);
  f.game.destroy();
  assert.equal(new BonusPuzzles(f.reload(false).inventory).afterLevel(100), undefined);
});

test('a failed acceptance write rolls back the ledger and permits the same offer to be retried', t => {
  enable(t);
  const f = analyticsFixture(undefined, false);
  t.after(() => { f.controls.failingSave = false; f.game.destroy(); });
  const bonus = new BonusPuzzles(f.game.inventory), before = f.game.data.puzzlesAccepted;
  f.controls.failingSave = true;
  assert.throws(() => bonus.accept(1, 2), /quota/);
  assert.equal(f.game.data.puzzlesAccepted, before);
  assert.deepEqual(f.persisted().puzzlesAccepted, []);
  assert.equal(bonus.afterLevel(2), 1);
  f.controls.failingSave = false;
  assert.equal(bonus.accept(1, 2), true);
  assert.equal(bonus.afterLevel(3), 2);
});

test('old saves retain known played puzzles but do not consume skipped lower IDs', t => {
  enable(t);
  const f = analyticsFixture({ puzzleRewards: { 2: '5e0', 101: '1e0' } }, false);
  t.after(() => f.game.destroy());
  assert.deepEqual(f.persisted().puzzlesAccepted, [2, 101]);
  const bonus = new BonusPuzzles(f.game.inventory);
  assert.equal(bonus.afterLevel(9), 1);
  assert.ok(bonus.accept(1, 9));
  assert.equal(bonus.afterLevel(10), 3);
  const analytics = { puzzleAttempts: { 3: 1 }, pending: [{ name: 'puzzle', params: { action: 'accept', puzzle_id: 4 },
    time: 1, eventClientId: 'old-accept' }, { name: 'puzzle', params: { action: 'skip', puzzle_id: 5 },
    time: 2, eventClientId: 'old-skip' }] };
  assert.deepEqual(readAcceptedPuzzles(undefined, { 2: '5e0' }, analytics), [2, 3, 4]);
  assert.deepEqual(readAcceptedPuzzles([], { 2: '5e0' }, analytics), [], 'new saves use gameplay acceptance, not debug rewards or telemetry');
});

test('malformed acceptance history is rejected instead of making a consumed puzzle available again', () => {
  for (const value of [null, {}, '1', [0], [-1], [1.5], ['1'], [1, 1], [NaN]])
    assert.throws(() => readAcceptedPuzzles(value, {}, { pending: [] }), /Invalid saved puzzle/);
});
