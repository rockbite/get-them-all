import { RescueResultReward } from '../../src/ui/minigame/RescueResultReward';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { PuzzleAnalytics, type PuzzleAnalyticsState } from '../../src/analytics/PuzzleAnalytics';
import type { AnalyticsEvents } from '../../src/analytics/AnalyticsEvents';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RescueBestReward, RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { RescueSave } from '../../src/storage/RescueSave';
import { playerSaveKey } from '../../src/storage/playerSaveScope';

/** Exercise real UI flow, save transactions and analytics without constructing GPU presentation. */
async function fixture(t: TestContext, covered = false) {
  const items = new Map<string, string>(), controls = { fail: false };
  const storage: Storage = {
    get length() { return items.size; }, key: i => [...items.keys()][i] ?? null,
    getItem: key => items.get(key) ?? null,
    setItem(key, value) { if (controls.fail) throw Error('quota'); items.set(key, value); },
    removeItem: key => { items.delete(key); }, clear: () => items.clear(),
  };
  Object.assign(globalThis, { localStorage: storage, window: new EventTarget(),
    document: Object.assign(new EventTarget(), { hidden: false }), location: { reload() {} } });
  const { RescueMiniGame } = await import('../../src/ui/minigame/RescueMiniGame');
  const { HudModal } = await import('../../src/ui/HudModal');
  const progress = new RescueSave(storage), state: PuzzleAnalyticsState = { pending: [] };
  let sequence = 0;
  const events: AnalyticsEvents = {
    capture: (name, params = {}) => ({ name, params: structuredClone(params), time: 123456 + sequence * 100,
      eventClientId: String(++sequence) }),
    deliver: () => false,
  };
  const analyticsKey = playerSaveKey('puzzle-analytics');
  const analytics = new PuzzleAnalytics(events, state,
    () => storage.setItem(analyticsKey, JSON.stringify(state)), 1, 0);
  const flights: string[] = [];
  const flow = Object.assign(Object.create(RescueMiniGame.prototype), {
    root: { visible: true }, screen: 'playing', hidden: [], modal: { close() {} },
    tutorial: progress, intro: { open() {}, update() {}, close() {} },
    puzzle: new RescuePuzzle(), best: new RescueBestReward(), rewards: progress, analytics,
    enter: (id: number) => progress.consumeRescueTicket(id),
    credited: new BigNumber(), attemptCredited: new BigNumber(), resultReward: new RescueResultReward(),
    onReward: (amount: BigNumber) => flights.push(amount.toSaveString()),
    drag: { cancel() {}, update() {} }, exitButton: { flying: false, clear() {}, update() {} },
    scene: { pose() {} }, coupling: { pose() {} }, delayedDrive: { pose() {} }, decoy: { pose() {} }, resultContent: { update() {} },
    layout() {}, redraw() {}, createPuzzle() { return new RescuePuzzle(); },
  });
  t.mock.getter(HudModal, 'top', () => covered ? undefined : flow.modal);
  const score = (rescued: number, lost: number) => {
    const puzzle: RescuePuzzle = flow.puzzle;
    puzzle.rescued = rescued; puzzle.lost = lost;
    puzzle.survivors.forEach((actor, i) => {
      actor.state = i < rescued ? 'rescued' : i < rescued + lost ? 'lost' : 'walking';
    });
    puzzle.reward.set(puzzle.rewardPerSurvivor).mul(new BigNumber(String(rescued)));
  };
  return { flow, progress, storage, controls, state, score, flights, events,
    rows: () => state.pending.map(row => row.params),
    ends: () => state.pending.filter(row => row.params.action === 'end').map(row => row.params),
    uncover() { covered = false; },
    reopen() {
      assert.equal(flow.currentScreen, 'result');
      assert.equal(flow.root.visible, true, 'results wait for Continue');
      flow.dismiss();
      assert.equal(flow.root.visible, false, 'a completed session returned to the park');
      flow.root.visible = true; flow.screen = 'playing'; flow.puzzle = new RescuePuzzle();
      flow.best = new RescueBestReward(); progress.best(1, flow.best.amount);
      flow.analytics = new PuzzleAnalytics(events, state,
        () => storage.setItem(analyticsKey, JSON.stringify(state)), 1, progress.completedCount);
    },
  };
}

test('intro, exit preview and background time do not contribute playable seconds', async t => {
  const f = await fixture(t, true);
  f.flow.showIntro(); f.flow.update(5);
  assert.deepEqual(f.rows().map(row => row.action), ['intro_required']);
  f.uncover(); f.flow.update(.25);
  f.flow.showExit(); f.flow.update(10); f.flow.resume();
  Object.assign(document, { hidden: true }); f.flow.update(8);
  Object.assign(document, { hidden: false }); f.flow.update(.5);
  f.score(5, 3); f.flow.showExit(); f.flow.confirmExit(); f.flow.dismiss();
  assert.equal(f.ends().length, 1);
  const end = f.ends()[0];
  assert.deepEqual([end.outcome, end.duration_sec, end.gems_granted], ['quit', .75, '5']);
  assert.deepEqual([end.survivors_total, end.survivors_rescued, end.survivors_killed, end.survivors_remaining], [12, 5, 3, 4]);
  assert.equal(f.progress.status(2), 'locked');
  assert.deepEqual(f.flights, ['5e0']);
});

test('first door movement records once per attempt and free replay starts its own counter', async t => {
  const f = await fixture(t);
  f.flow.update(.25);
  const drag = (frames: number) => {
    const puzzle: RescuePuzzle = f.flow.puzzle;
    assert.ok(puzzle.beginDrag(0));
    for (let i = 0; i < frames; i++) {
      puzzle.drag(.01 * puzzle.crank.gearRatio, .02); f.flow.update(.02);
    }
    puzzle.endDrag();
  };
  drag(2); assert.equal(f.rows().filter(row => row.action === 'first_move').length, 0);
  drag(45); drag(45);
  f.flow.replay(); drag(45);
  assert.deepEqual(f.rows().filter(row => row.action === 'first_move').map(row =>
    [row.run_number, row.attempt_number, row.start_type, row.time_to_first_move_sec]),
  [[1, 1, 'fresh', 1.09], [2, 2, 'replay', .8]]);
});

test('free replay ends the current attempt before retry starts and only improvements are paid', async t => {
  const f = await fixture(t);
  f.flow.update(.4); f.score(5, 1); f.flow.replay();
  f.flow.update(.6); f.score(3, 9); f.flow.update(.1);
  assert.equal(f.flow.currentScreen, 'result');
  f.reopen(); f.flow.update(.5); f.score(8, 4); f.flow.update(.1);
  f.reopen(); f.flow.update(.8); f.score(8, 4); f.flow.update(.1);
  f.flow.dismiss();
  assert.deepEqual(f.ends().map(row => [row.outcome, row.duration_sec, row.gems_granted]),
    [['restart', .4, '0'], ['completed', .6, '5'], ['completed', .5, '3'], ['completed', .8, '0']]);
  assert.deepEqual(f.rows().filter(row => row.action === 'start' || row.action === 'end').map(row =>
    [row.action, row.attempt_number, row.start_type]), [
    ['start', 1, 'fresh'], ['end', 1, 'fresh'], ['start', 2, 'replay'], ['end', 2, 'replay'],
    ['start', 3, 'retry'], ['end', 3, 'retry'], ['start', 4, 'retry'], ['end', 4, 'retry'],
  ]);
  assert.ok(f.state.pending.every((row, i, all) => !i || row.time > all[i - 1].time));
  assert.equal(f.progress.gems.compareTo(new BigNumber('8')), 0);
  assert.equal(f.progress.status(2), 'locked');
  assert.deepEqual(f.flights, ['5e0', '3e0']);
});

test('checkpoint, completion and exit count every durable gem once in analytics and reward presentation', async t => {
  const f = await fixture(t), poolUsed = BigNumber.poolStats().used;
  f.flow.update(.25); f.score(5, 0);
  f.flow.checkpoint(); f.flow.checkpoint();
  assert.equal(f.progress.gems.compareTo(new BigNumber('5')), 0);
  assert.equal(f.ends().length, 0, 'a checkpoint does not end the playable attempt');
  assert.equal(BigNumber.poolStats().used, poolUsed);
  f.score(12, 0); f.flow.exitButton.flying = true; f.flow.update(.1);
  f.flow.checkpoint();
  assert.equal(f.progress.status(2), 'available');
  assert.equal(f.ends().length, 0, 'the final flyout still owns the board');
  f.flow.exitButton.flying = false; f.flow.update(.1);
  f.flow.checkpoint(); f.flow.dismiss(); f.flow.dismiss();
  assert.deepEqual(f.ends().map(row => [row.outcome, row.gems_granted]), [['completed', '12']]);
  assert.deepEqual(f.flights, ['1.2e1']);
  assert.equal(f.progress.gems.compareTo(new BigNumber('12')), 0);
  assert.equal(BigNumber.poolStats().used, poolUsed);
  assert.equal(new RescueSave(f.storage).status(2), 'available');
});

test('checkpoint grants belong to the attempt before replay and remain in the visit reward callback', async t => {
  const f = await fixture(t), poolUsed = BigNumber.poolStats().used;
  f.flow.update(.2); f.score(5, 0); f.flow.checkpoint(); f.flow.replay();
  assert.deepEqual(f.ends().map(row => [row.outcome, row.gems_granted]), [['restart', '5']]);
  f.flow.update(.3); f.score(8, 4); f.flow.update(.1);
  f.reopen(); f.flow.update(.2); f.score(7, 5); f.flow.update(.1); f.flow.dismiss();
  assert.deepEqual(f.ends().map(row => [row.outcome, row.gems_granted]),
    [['restart', '5'], ['completed', '3'], ['completed', '0']]);
  assert.deepEqual(f.flights, ['8e0']);
  assert.equal(f.progress.gems.compareTo(new BigNumber('8')), 0);
  assert.equal(f.progress.status(2), 'locked');
  assert.equal(BigNumber.poolStats().used, poolUsed);
});

test('failed checkpoint and completion do not end an attempt, unlock a level or leak pooled amounts', async t => {
  const f = await fixture(t), poolUsed = BigNumber.poolStats().used;
  f.flow.update(.2); f.score(12, 0); f.controls.fail = true;
  assert.throws(() => f.flow.checkpoint(), /quota/);
  assert.throws(() => f.flow.finish(), /quota/);
  assert.equal(f.flow.currentScreen, 'playing');
  assert.equal(f.progress.status(2), 'locked');
  assert.equal(f.progress.gems.compareTo(BigNumber.ZERO), 0);
  assert.equal(f.flow.credited.compareTo(BigNumber.ZERO), 0);
  assert.equal(f.flow.attemptCredited.compareTo(BigNumber.ZERO), 0);
  assert.equal(f.flow.resultReward.added.compareTo(BigNumber.ZERO), 0, 'failed saves cannot appear on the receipt');
  assert.equal(f.ends().length, 0);
  assert.equal(BigNumber.poolStats().used, poolUsed);
  f.controls.fail = false; f.flow.checkpoint(); f.flow.finish(); f.flow.dismiss();
  assert.deepEqual(f.ends().map(row => row.gems_granted), ['12']);
  assert.deepEqual(f.flights, ['1.2e1']);
  assert.equal(f.progress.status(2), 'available');
  assert.equal(BigNumber.poolStats().used, poolUsed);
});

test('a failed final improvement retains prior checkpoint credit until a successful settlement', async t => {
  const f = await fixture(t);
  f.flow.update(.2); f.score(5, 0); f.flow.checkpoint();
  f.score(12, 0); f.controls.fail = true;
  assert.throws(() => f.flow.finish(), /quota/);
  assert.equal(f.flow.attemptCredited.compareTo(new BigNumber('5')), 0);
  assert.equal(f.flow.resultReward.added.toIntegerString(), '5', 'only the successful checkpoint appears');
  assert.equal(f.ends().length, 0);
  f.controls.fail = false; f.flow.finish(); f.flow.dismiss();
  assert.equal(f.flow.resultReward.added.toIntegerString(), '12');
  assert.deepEqual(f.ends().map(row => row.gems_granted), ['12']);
  assert.deepEqual(f.flights, ['1.2e1']);
});

test('leaving during the final gem flight completes the attempt once', async t => {
  const f = await fixture(t);
  f.flow.update(.5); f.score(12, 0); f.flow.exitButton.flying = true;
  f.flow.update(1); f.flow.showExit(); f.flow.dismiss();
  assert.deepEqual(f.ends().map(row => [row.outcome, row.duration_sec, row.gems_granted]), [['completed', .5, '12']]);
  assert.equal(f.progress.status(2), 'available');
});

test('attempt counters and unacknowledged end rows survive telemetry reload', async t => {
  const f = await fixture(t);
  f.flow.update(.5); f.score(12, 0); f.flow.finish(); f.flow.dismiss();
  const saved: PuzzleAnalyticsState = JSON.parse(f.storage.getItem(playerSaveKey('puzzle-analytics'))!);
  assert.equal(saved.puzzleAttempts?.['1'], 1);
  assert.equal(saved.pending.filter(row => row.params.action === 'end').length, 1);
  assert.equal(saved.pending.find(row => row.params.action === 'end')!.params.gems_granted, '12');
  new PuzzleAnalytics(f.events, saved, () => {}, 1, 1).play(.1);
  assert.equal(saved.puzzleAttempts?.['1'], 2);
  assert.equal(saved.pending.at(-1)!.params.start_type, 'retry');
});

test('an unavailable analytics service does not block completion or create attempt counters', async t => {
  const f = await fixture(t);
  f.flow.analytics = undefined;
  f.flow.update(.2); f.score(12, 0); f.flow.checkpoint(); f.flow.finish(); f.flow.dismiss();
  assert.equal(f.progress.status(2), 'available');
  assert.deepEqual(f.flights, ['1.2e1']);
  assert.deepEqual(f.state, { pending: [] });
  assert.equal(f.storage.getItem(playerSaveKey('puzzle-analytics')), null);
});

test('result retries spend a ticket while exit/resume and settlement do not', async t => {
  const f = await fixture(t);
  f.progress.consumeRescueTicket(1);
  f.flow.update(.2);
  f.flow.showExit(); f.flow.resume(); f.flow.checkpoint();
  assert.equal(f.progress.tickets.toSaveString(), '4e0');
  f.score(5, 7); f.flow.finish();
  assert.equal(f.progress.tickets.toSaveString(), '4e0');
  f.flow.replay();
  assert.equal(f.progress.tickets.toSaveString(), '3e0');
  assert.equal(f.flow.currentScreen, 'playing');
  assert.equal(f.flow.currentPuzzle.rescued, 0);
  assert.equal(f.progress.gems.toSaveString(), '5e0');
});

test('an empty wallet leaves a retry on its existing result without resetting puzzle or rewards', async t => {
  const f = await fixture(t);
  for (let i = 0; i < 5; i++) f.progress.consumeRescueTicket(1);
  f.flow.update(.2); f.score(5, 7); f.flow.finish();
  const puzzle = f.flow.currentPuzzle, revision = f.progress.revision;
  f.flow.replay();
  assert.equal(f.flow.currentPuzzle, puzzle);
  assert.equal(f.flow.currentScreen, 'result');
  assert.equal(f.progress.revision, revision);
  assert.equal(f.progress.gems.toSaveString(), '5e0');
  assert.equal(f.rows().filter(row => row.action === 'start').length, 1);
});

test('a rejected entry cannot open a board, tutorial or mutate the current scene', async t => {
  const f = await fixture(t);
  for (let i = 0; i < 5; i++) f.progress.consumeRescueTicket(1);
  f.flow.root.visible = false;
  const puzzle = f.flow.currentPuzzle;
  assert.equal(f.flow.open(1), false);
  assert.equal(f.flow.active, false);
  assert.equal(f.flow.currentPuzzle, puzzle);
  assert.equal(f.progress.needsRescueIntro, true);
});
