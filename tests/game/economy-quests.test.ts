import assert from 'node:assert/strict';
import test from 'node:test';
import { setLocale } from '../../src/localization';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { readLevel } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { QuestLog, type Quest } from '../../src/game/economy/Quests';

/** Two stations and three stars each. `costs` are the stations' first costs. */
function level(costs: [number, number], motor = [10, 20]) {
  return readLevel({
    id: 'quests', maxStationLevel: 6, starLevels: [3, 5, 6], crowdSeconds: 30, crowdTarget: 75,
    stations: [
      { id: 'a', firstCost: costs[0], value: 1, interval: 2, stars: ['walkers', 'value', 'walkers'] },
      { id: 'b', firstCost: costs[1], value: 40, interval: 4, stars: ['value', 'walkers', 'value'] },
    ],
    upgrades: [],
    door: { gear: [5], flywheel: [], motor, size: [], blade: [] },
    finishPrice: 1000,
    questsShown: 3,
  }, 'quest level');
}

const ids = (quests: readonly Quest[]) => quests.map(q => q.id);
const peak = BigNumber.fromSaveString('1e400');
const paid = () => {};

/** Finish every objective, then collect a row at a time in its authored order. */
function all(def = level([10, 20])) {
  const run = new LevelRun(def), log = new QuestLog(run, () => 1000, () => peak, []);
  for (const part of ['gear', 'motor', 'flywheel', 'size', 'blade'] as const) {
    while (run.upgradeDoor(part));
  }
  def.stations.forEach((_, i) => { while (run.upgradeStation(i)); });
  let row = log.active();
  const quests: Quest[] = [];
  while (row.some(q => q.id !== 'finish')) {
    for (const q of row) if (q.id !== 'finish') {
      assert.equal(log.claim(q, paid), true);
      quests.push(q);
    }
    row = log.active();
  }
  return [...quests, ...row];
}

test('generated quests follow station cost order and use icons for the actual objective', () => {
  const quests = all();
  assert.deepEqual(ids(quests), ['star-a-3', 'open-b', 'star-a-5', 'star-a-6', 'star-b-3', 'star-b-5', 'star-b-6', 'finish']);
  assert.deepEqual(ids(all(level([1000, 1]))).slice(0, 4), ['open-b', 'star-b-3', 'star-b-5', 'star-b-6']);
  assert.deepEqual(ids(all(level([10, 13.19999868]))).slice(0, 2), ['open-b', 'star-a-3']);
  assert.deepEqual(quests.map(q => q.station), [0, 1, 0, 0, 1, 1, 1, undefined]);
  assert.deepEqual(quests.map(q => q.target), [3, 1, 5, 6, 3, 5, 6, 12]);
  assert.deepEqual(quests.slice(0, 3).map(q => q.icon), ['quest-level', 'quest-open', 'quest-level']);
  assert.equal(quests.at(-1)?.icon, 'quest-level');
  assert.equal(all(levels[0])[0].icon, 'quest-admit');
});

test('every shipped level exposes all authored or generated quests and the finish', () => {
  for (const def of levels) {
    const quests = ids(all(def));
    assert.equal(new Set(quests).size, quests.length);
    assert.equal(quests.at(-1), 'finish');
    const steps = def.stations.length * (def.starLevels.length + 1) - 1;
    assert.equal(quests.length, 1 + (def.quests?.length ?? steps));
  }
});

test('only the selected ready quest pays, and reload preserves each track', () => {
  const run = new LevelRun(level([10, 20])), log = new QuestLog(run, () => 0, () => peak, []);
  const shown = log.active(), [left, middle, right] = shown;
  let payments = 0;
  const pay = () => { payments++; };
  assert.equal(log.claim(middle, pay), false);
  while (run.upgradeStation(0));
  while (run.upgradeStation(1));
  assert.equal(log.active(), shown);
  assert.equal(payments, 0);
  assert.equal(log.claim(middle, pay), true);
  assert.equal(log.claim(middle, pay), false);
  assert.equal(payments, 1);
  assert.deepEqual(log.claimed, [middle.id]);
  assert.equal(log.active()[0], left);
  assert.equal(log.active()[2], right);
  const next = log.active()[1];
  assert.equal(log.trackOf(next), 1);
  assert.equal(next.progress(), next.target);
  const restored = new QuestLog(run, () => 0, () => peak, log.claimed);
  assert.deepEqual(ids(restored.active()), ids(log.active()));
  assert.equal(restored.claim(middle, pay), false);
  assert.equal(payments, 1);
});

test('the finish quest reports station progress and cannot pay a gem', () => {
  const def = level([10, 20]), run = new LevelRun(def);
  const log = new QuestLog(run, () => 0, () => peak, ids(all(def)).filter(id => id !== 'finish'));
  const [finish] = log.active();
  assert.equal(finish.id, 'finish');
  while (run.upgradeStation(0));
  assert.equal(log.finishReady, false);
  while (run.upgradeStation(1));
  assert.equal(log.finishReady, true);
  assert.equal(finish.progress(), finish.target);
  assert.equal(log.claim(finish, () => assert.fail('finish paid a gem')), false);
});

test('an authored ring goal handles balances beyond native number range', () => {
  const def = { ...level([10, 20]), questsShown: 1 };
  const load = (amount: string) => readLevel({ ...def, quests: [{ id: 'rich', type: 'rings', amount }] }, 'rings.json');
  assert.throws(() => load('oops'), /quests\[0\]\.amount/);
  const run = new LevelRun(load('2e400'));
  const rings = BigNumber.fromSaveString('1e400');
  const log = new QuestLog(run, () => 0, () => rings, []);
  const [quest] = log.active();
  assert.equal(log.claim(quest, paid), false);
  rings.add(BigNumber.fromSaveString('1e400'));
  assert.equal(log.claim(quest, paid), true);
});

test('quest guidance resolves the next step from the live run and leaves progress untouched', () => {
  const def = level([10, 3]);
  const run = new LevelRun({ ...def, quests: [
    { id: 'entry', type: 'admit', count: 3 },
    { id: 'drive', type: 'door', upgrade: 'motor', level: 1 },
    { id: 'cash', type: 'earn-rings', amount: '2e400' },
  ] });
  const log = new QuestLog(run, () => 0, () => peak, []);
  const [entry, drive, cash] = log.active(), before = run.snapshot();
  assert.deepEqual(entry.guide(), { type: 'wheel', purpose: 'admit' });
  assert.deepEqual(drive.guide(), { type: 'door', upgrade: 'gear' });
  assert.deepEqual(cash.guide(), { type: 'wheel', purpose: 'rings' });
  assert.deepEqual(run.snapshot(), before);
  assert.deepEqual(log.claimed, []);
  run.upgradeDoor('gear');
  assert.deepEqual(drive.guide(), { type: 'door', upgrade: 'motor' });
});

test('station guides include locked stations and the finish guide advances to the remaining work', () => {
  const def = level([10, 3]), run = new LevelRun(def);
  const log = new QuestLog(run, () => 0, () => peak, []);
  for (const quest of log.active()) {
    assert.deepEqual(quest.guide(), { type: 'station', index: quest.station });
  }
  const [finish] = new QuestLog(run, () => 0, () => peak, ids(all(def)).filter(id => id !== 'finish')).active();
  assert.deepEqual(finish.guide(), { type: 'station', index: 1 });
  while (run.upgradeStation(1));
  assert.deepEqual(finish.guide(), { type: 'station', index: 0 });
  while (run.upgradeStation(0));
  assert.deepEqual(finish.guide(), { type: 'wheel', purpose: 'rings' });
});


test('an active quest follows language switches without replacing the quest or its progress', async () => {
  const run = new LevelRun(levels[0]);
  const log = new QuestLog(run, () => 2, () => peak, []);
  const [quest] = log.active();
  assert.equal(quest.title, 'Get 3 people through');
  try {
    await setLocale('es');
    assert.equal(log.active()[0], quest);
    assert.equal(quest.title, 'Deja pasar a 3 personas');
    assert.equal(quest.progress(), 2);
    await setLocale('hy');
    assert.equal(quest.title, 'Անցկացրու 3 հոգու');
    assert.equal(quest.progress(), 2);
  } finally {
    await setLocale('en');
  }
  assert.equal(quest.title, 'Get 3 people through');
});
