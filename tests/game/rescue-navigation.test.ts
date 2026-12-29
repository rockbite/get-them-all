import { RescueResultReward } from '../../src/ui/minigame/RescueResultReward';
import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RescueBestReward, RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { RescueSave } from '../../src/storage/RescueSave';
import { ParkBuildTutorial } from '../../src/tutorial/ParkBuildTutorial';

async function fixture(built = true, previousBest = 0) {
  const items = new Map<string, string>();
  const storage: Storage = {
    get length() { return items.size; }, key: i => [...items.keys()][i] ?? null,
    getItem: key => items.get(key) ?? null, setItem: (key, value) => { items.set(key, value); },
    removeItem: key => { items.delete(key); }, clear: () => items.clear(),
  };
  Object.assign(globalThis, { window: new EventTarget(), document: new EventTarget() });
  const { RescueMiniGame } = await import('../../src/ui/minigame/RescueMiniGame');
  const { HomeScreen } = await import('../../src/ui/home/HomeScreen');
  const progress = new RescueSave(storage);
  if (previousBest) progress.settle(1, new BigNumber(String(previousBest)), previousBest === 12);
  if (built) progress.addDebugParkPart(1);
  const destinations: string[] = [], rewards: string[] = [];
  const home = Object.assign(Object.create(HomeScreen.prototype), {
    buildTutorial: new ParkBuildTutorial(progress),
    select: (page: string) => destinations.push(page), update() {},
  });
  // Real settlement and navigation owners with GPU presentation stubbed out.
  const flow = Object.assign(Object.create(RescueMiniGame.prototype), {
    puzzle: new RescuePuzzle(), best: new RescueBestReward(), rewards: progress,
    credited: new BigNumber(), attemptCredited: new BigNumber(), resultReward: new RescueResultReward(),
    screen: 'playing', root: { visible: true }, hidden: [], modal: { close() {} },
    drag: { cancel() {} }, exitButton: { clear() {} }, redraw() {},
    onClose: (earnedReward: boolean) => home.returnFromRescue(earnedReward),
    onReward: (amount: BigNumber) => rewards.push(amount.toIntegerString()),
  });
  progress.best(1, flow.best.amount);
  flow.resultReward.begin(flow.best.amount);
  const score = (rescued: number, lost = 0) => {
    flow.puzzle.rescued = rescued; flow.puzzle.lost = lost;
    flow.puzzle.reward.set(rescued);
  };
  return { flow, score, destinations, rewards, progress };
}

test('exiting with no reward returns to levels even after park construction has started', async () => {
  const f = await fixture();
  f.flow.showExit(); f.flow.resume();
  assert.deepEqual(f.destinations, [], 'resuming the preview does not navigate');
  f.flow.showExit(); f.flow.confirmExit(); f.flow.dismiss();
  assert.deepEqual(f.destinations, ['rescue']);
  assert.deepEqual(f.rewards, []);
});

test('a zero-rescue loss keeps its result until Continue, then returns to levels', async () => {
  const f = await fixture();
  f.score(0, 12); f.flow.finish();
  assert.equal(f.flow.currentScreen, 'result');
  assert.equal(f.flow.active, true);
  assert.deepEqual(f.destinations, []);
  f.flow.dismiss();
  assert.deepEqual(f.destinations, ['rescue']);
});

test('a fully rescued replay with no improvement returns to levels without paying again', async () => {
  const f = await fixture(true, 12);
  f.score(12); f.flow.finish(); f.flow.dismiss();
  assert.deepEqual(f.destinations, ['rescue']);
  assert.deepEqual(f.rewards, []);
  assert.equal(f.progress.gems.toIntegerString(), '12');
});

test('a new improvement returns to the park after final settlement', async () => {
  const f = await fixture(true, 5);
  f.score(8, 4); f.flow.finish(); f.flow.dismiss();
  assert.deepEqual(f.destinations, ['build']);
  assert.deepEqual(f.rewards, ['3']);
});

test('a reward saved by a background checkpoint still counts for the session destination', async () => {
  const f = await fixture();
  f.score(5); f.flow.checkpoint();
  assert.equal(f.progress.gems.toIntegerString(), '5');
  assert.equal(f.flow.resultReward.added.toIntegerString(), '5');
  assert.equal(f.flow.resultReward.previous.toIntegerString(), '0');
  f.flow.showExit(); f.flow.confirmExit();
  assert.equal(f.flow.resultReward.added.toIntegerString(), '5', 'checkpoint credit remains on the receipt');
  assert.deepEqual(f.destinations, ['build']);
  assert.deepEqual(f.rewards, ['5']);
});

for (const [previous, current, added] of [[0, 4, 4], [4, 3, 0], [4, 4, 0], [4, 5, 1], [12, 12, 0]]) {
  test(`result receipt: previous ${previous}, collected ${current}, bank +${added}`, async () => {
    const f = await fixture(true, previous);
    f.score(current, 12 - current);
    f.flow.finish();
    assert.equal(f.flow.resultReward.previous.toIntegerString(), String(previous));
    assert.equal(f.flow.resultReward.added.toIntegerString(), String(added));
    assert.equal(f.progress.gems.toIntegerString(), String(previous + added));
    assert.equal(f.flow.attemptCredited.toIntegerString(), '0', 'analytics consumes its independent amount');
    f.flow.finish(); f.flow.dismiss();
    assert.equal(f.flow.resultReward.added.toIntegerString(), String(added), 'redraw/Continue cannot repeat or erase the receipt');
  });
}

test('rewarded first visits retain the tutorial affordability routing', async () => {
  for (const [rescued, destination] of [[3, 'rescue'], [4, 'build']] as const) {
    const f = await fixture(false);
    f.score(rescued); f.flow.showExit(); f.flow.confirmExit();
    assert.deepEqual(f.destinations, [destination]);
  }
});
