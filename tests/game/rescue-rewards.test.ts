import { RescueResultReward } from '../../src/ui/minigame/RescueResultReward';
import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { rescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescueBestReward, RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { readRescueRewardClaims, RescueRewards } from '../../src/game/minigame/RescueRewards';
import { accountEpochKey } from '../../src/storage/accountEpoch';
import { analyticsFixture, maxedRun } from './analyticsFixture';

// Keep the reusable campaign wallet coverage behind the standalone game's narrow reward port.
// Standalone completion/unlock persistence is covered with the actual RescueSave in rescue-save.test.ts.
function progressPort(rewards: RescueRewards) {
  return {
    best: (id: number, out: BigNumber) => rewards.best(id, out),
    settle: (id: number, total: BigNumber, _completed: boolean) => rewards.claim(id, total),
  };
}

test('bonus rewards save between campaign levels without overwriting the next run', t => {
  const f = analyticsFixture({ levelIndex: 1, run: maxedRun(1), rings: '1e30', gems: '1e2' }, false);
  const { game } = f;
  t.after(() => game.destroy());
  assert.ok(game.finishLevel());
  const next = f.persisted(), rewards = new RescueRewards(game.inventory);
  let notifications = 0;
  game.gemJournal.onChange(() => { notifications++; });
  assert.equal(rewards.claim(1, new BigNumber('5')), true);
  assert.equal(f.persisted().gems, '1.05e2');
  assert.deepEqual(f.persisted().puzzleRewards, { 1: '5e0' });
  assert.deepEqual(f.persisted().run, next.run);
  assert.equal(f.persisted().levelIndex, next.levelIndex);
  assert.equal(f.persisted().rings, next.rings);
  assert.equal(notifications, 1);
  game.continueToNextLevel();
  assert.equal(game.data.gems.compareTo(new BigNumber('105')), 0);
});

test('retries and reopened puzzles only pay improvements, including after reload and spending', t => {
  const f = analyticsFixture(undefined, false);
  t.after(() => f.game.destroy());
  let rewards = new RescueRewards(f.game.inventory);
  assert.equal(rewards.claim(1, new BigNumber('5')), true);
  assert.equal(rewards.claim(1, new BigNumber('5')), false);
  assert.equal(rewards.claim(1, new BigNumber('3')), false);
  assert.equal(rewards.claim(1, new BigNumber('8')), true);
  assert.equal(f.persisted().gems, '8e0');
  f.game.inventory.commitPermanent(data => { data.gems.sub(new BigNumber('3')); });
  f.game.destroy();
  rewards = new RescueRewards(f.reload(false).inventory);
  assert.equal(rewards.best(1, new BigNumber()).compareTo(new BigNumber('8')), 0);
  assert.equal(rewards.claim(1, new BigNumber('8')), false);
  assert.equal(f.persisted().gems, '5e0', 'spending cannot make an old reward claimable again');
  assert.equal(rewards.claim(1, new BigNumber('12')), true);
  assert.equal(rewards.claim(1, new BigNumber('12')), false);
  assert.equal(f.persisted().gems, '9e0');
  assert.equal(rewards.claim(2, new BigNumber('12')), true);
  assert.equal(rewards.claim(7, new BigNumber('16')), true);
  assert.equal(f.persisted().gems, '3.7e1');
  assert.deepEqual(f.persisted().puzzleRewards, { 1: '1.2e1', 2: '1.2e1', 7: '1.6e1' });
});

for (const finished of [false, true]) test(`failed reward saves roll back gems and claims (campaign finished: ${finished})`, t => {
  const f = analyticsFixture({ levelIndex: 1, run: maxedRun(1), rings: '1e30' }, false);
  t.after(() => { f.controls.failingSave = false; f.game.destroy(); });
  if (finished) assert.ok(f.game.finishLevel());
  const rewards = new RescueRewards(f.game.inventory);
  rewards.claim(1, new BigNumber('5'));
  const gems = f.game.data.gems, claims = f.game.data.puzzleRewards;
  let notifications = 0;
  f.game.gemJournal.onChange(() => { notifications++; });
  f.controls.failingSave = true;
  assert.throws(() => rewards.claim(1, new BigNumber('8')), /quota/);
  assert.equal(f.game.data.gems, gems);
  assert.equal(f.game.data.puzzleRewards, claims);
  assert.equal(f.persisted().gems, '5e0');
  assert.deepEqual(f.persisted().puzzleRewards, { 1: '5e0' });
  assert.equal(notifications, 0);
  f.controls.failingSave = false;
  assert.equal(rewards.claim(1, new BigNumber('8')), true);
  assert.equal(f.persisted().gems, '8e0');
  assert.equal(notifications, 1);
});

test('old saves have no claims; malformed ledgers cannot silently reset duplicate protection', t => {
  const f = analyticsFixture({ gems: '7e0' }, false);
  t.after(() => f.game.destroy());
  assert.deepEqual(f.game.data.puzzleRewards, {});
  assert.equal(f.persisted().gems, '7e0');
  assert.deepEqual(readRescueRewardClaims(undefined), {});
  for (const invalid of [null, [], 'bad', { 0: '1e0' }, { 1: 5 }, { 1: '5' }, { 1: '-1e0' }, { bad: '1e0' }]) {
    assert.throws(() => readRescueRewardClaims(invalid));
  }
  const historical = { 101: '1.2345678901234567e40' };
  assert.deepEqual(readRescueRewardClaims(historical), historical, 'historical claims retain lossless amounts');
});

test('zero, excessive and stale-account rewards do not change the wallet', t => {
  const f = analyticsFixture(undefined, false);
  t.after(() => f.game.destroy());
  const rewards = new RescueRewards(f.game.inventory);
  assert.equal(rewards.claim(1, new BigNumber()), false);
  assert.throws(() => rewards.claim(1, new BigNumber('13')), /Invalid puzzle reward/);
  assert.throws(() => rewards.claim(1, BigNumber.fromSaveString('-1e0')), /Invalid puzzle reward/);
  assert.throws(() => rewards.claim(99, new BigNumber('1')), /Unknown rescue puzzle/);
  localStorage.setItem(accountEpochKey, 'restored-account');
  assert.throws(() => rewards.claim(1, new BigNumber('5')), /account has changed/);
  assert.equal(f.game.data.gems.compareTo(BigNumber.ZERO), 0);
  assert.deepEqual(f.game.data.puzzleRewards, {});
  assert.equal(f.persisted().gems, '0');
});

test('large authored gem rewards remain BigNumber amounts through persistence and retry deltas', t => {
  const layout = rescueLayout(1), original = layout.rewardPerSurvivor;
  layout.rewardPerSurvivor = '1000000000000000000000000000000';
  t.after(() => { layout.rewardPerSurvivor = original; });
  const f = analyticsFixture(undefined, false);
  t.after(() => f.game.destroy());
  let rewards = new RescueRewards(f.game.inventory);
  const first = new BigNumber(layout.rewardPerSurvivor).mul(new BigNumber('5'));
  rewards.claim(1, first);
  assert.equal(f.persisted().gems, first.toSaveString());
  f.game.destroy();
  rewards = new RescueRewards(f.reload(false).inventory);
  assert.equal(rewards.claim(1, first), false);
  const improved = new BigNumber(layout.rewardPerSurvivor).mul(new BigNumber('8'));
  assert.equal(rewards.claim(1, improved), true);
  assert.equal(f.persisted().gems, improved.toSaveString());
  assert.equal(f.persisted().puzzleRewards[1], improved.toSaveString());
  assert.equal(first.compareTo(new BigNumber('5000000000000000000000000000000')), 0);
});

test('the puzzle UI buffers retries and settles each session before returning to the park', async t => {
  const f = analyticsFixture(undefined, false);
  t.after(() => { f.controls.failingSave = false; f.game.destroy(); });
  const { RescueMiniGame } = await import('../../src/ui/minigame/RescueMiniGame');
  const { HudModal } = await import('../../src/ui/HudModal');
  const flights: string[] = [];
  // Exercise the real flow methods without constructing GPU presentation objects.
  const flow = Object.assign(Object.create(RescueMiniGame.prototype), {
    puzzle: new RescuePuzzle(), best: new RescueBestReward(), rewards: progressPort(new RescueRewards(f.game.inventory)),
    credited: new BigNumber(), attemptCredited: new BigNumber(), resultReward: new RescueResultReward(), onReward: (amount: BigNumber) => flights.push(amount.toSaveString()),
    enter: () => true, screen: 'playing', root: { visible: true }, hidden: [], modal: { close() {} },
    drag: { cancel() {}, update() {} }, exitButton: { clear() {}, update() {} }, scene: { pose() {} }, coupling: { pose() {} }, delayedDrive: { pose() {} }, decoy: { pose() {} },
    resultContent: { update() {} }, layout() {}, redraw() {}, createPuzzle() { return new RescuePuzzle(); },
  });
  t.mock.getter(HudModal, 'top', () => flow.modal);
  t.mock.method(flow.puzzle, 'update', () => { flow.puzzle.reward.set(new BigNumber('5')); flow.puzzle.rescued = 5; });
  f.controls.failingSave = true;
  flow.update(1 / 60);
  assert.equal(flow.best.amount.compareTo(new BigNumber('5')), 0, 'rescues update the temporary best without writing a save');
  assert.equal(f.game.data.gems.compareTo(BigNumber.ZERO), 0);
  assert.deepEqual(f.game.data.puzzleRewards, {});
  f.controls.failingSave = false;
  flow.update(1 / 60);
  assert.equal(f.persisted().gems, '0', 'flyouts do not credit the campaign wallet');
  flow.replay();
  assert.equal(flow.screen, 'playing');
  assert.equal(flow.root.visible, true);
  assert.equal(flow.puzzle.rescued, 0, 'the standalone replay starts a fresh attempt immediately');
  assert.equal(f.persisted().gems, '0', 'an admitted replay retains the buffered best without paying out');
  flow.showExit();
  flow.resume();
  assert.equal(f.persisted().gems, '0', 'opening and cancelling exit do not pay out');
  flow.startAttempt();
  assert.equal(f.persisted().gems, '0', 'HUD replay buffers the partial attempt without paying it');
  flow.puzzle.reward.set(new BigNumber('3'));
  flow.finish();
  assert.equal(f.persisted().gems, '5e0', 'completion pays the buffered best even after a worse retry');
  assert.equal(flow.root.visible, true);
  flow.dismiss();
  assert.equal(flow.root.visible, false);
  flow.root.visible = true; flow.startAttempt();
  flow.puzzle.reward.set(new BigNumber('8'));
  f.controls.failingSave = true;
  assert.throws(() => flow.finish(), /quota/);
  assert.equal(flow.screen, 'playing');
  assert.equal(f.persisted().gems, '5e0');
  assert.equal(flow.best.amount.compareTo(new BigNumber('8')), 0, 'failed payout retains the pending best for another save attempt');
  f.controls.failingSave = false;
  flow.finish();
  flow.finish();
  assert.equal(f.persisted().gems, '8e0', 'improvement pays only three extra gems, once');
  assert.equal(flow.root.visible, true);
  flow.dismiss();
  assert.equal(flow.root.visible, false);
  flow.root.visible = true; flow.startAttempt();
  flow.puzzle.reward.set(new BigNumber('10'));
  flow.showExit();
  flow.resume();
  assert.equal(f.persisted().gems, '8e0', 'the exit preview does not grant the improvement');
  assert.deepEqual(flights, ['5e0', '3e0'], 'each completed session returns and presents only its new credit');
  let closed = 0;
  flow.onClose = () => { closed++; };
  flow.showExit();
  f.controls.failingSave = true;
  assert.throws(() => flow.confirmExit(), /quota/);
  assert.equal(flow.screen, 'exit');
  assert.equal(flow.root.visible, true);
  assert.equal(closed, 0);
  assert.equal(f.persisted().gems, '8e0');
  assert.deepEqual(flights, ['5e0', '3e0'], 'a failed claim cannot start another flyout');
  f.controls.failingSave = false;
  flow.confirmExit();
  assert.equal(closed, 1);
  assert.equal(f.persisted().gems, '1e1', 'confirmed exit pays only the uncredited improvement');
  flow.dismiss();
  assert.equal(closed, 1);
  assert.equal(f.persisted().gems, '1e1');
  assert.equal(flow.best.amount.compareTo(new BigNumber('10')), 0);
  assert.deepEqual(flights.map(value => BigNumber.fromSaveString(value).toIntegerString()), ['5', '3', '2'],
    'each visit presents only its improvement after returning');
});

test('a historical paid best above a later catalog cap can be closed without paying again', t => {
  const f = analyticsFixture({ gems: '2e1', puzzleRewards: { 1: '2e1' } }, false);
  t.after(() => f.game.destroy());
  const rewards = new RescueRewards(f.game.inventory);
  assert.equal(rewards.claim(1, rewards.best(1, new BigNumber())), false);
  assert.equal(f.persisted().gems, '2e1');
  assert.deepEqual(f.persisted().puzzleRewards, { 1: '2e1' });
});

test('completion pays after the last flyout and keeps the result visible until Continue without paying twice', async t => {
  const f = analyticsFixture(undefined, false);
  t.after(() => f.game.destroy());
  const { RescueMiniGame } = await import('../../src/ui/minigame/RescueMiniGame');
  const { HudModal } = await import('../../src/ui/HudModal');
  const flights: string[] = [];
  const flow = Object.assign(Object.create(RescueMiniGame.prototype), {
    puzzle: new RescuePuzzle(), best: new RescueBestReward(), rewards: progressPort(new RescueRewards(f.game.inventory)),
    credited: new BigNumber(), attemptCredited: new BigNumber(), resultReward: new RescueResultReward(), onReward: (amount: BigNumber) => flights.push(amount.toSaveString()),
    ads: () => undefined, screen: 'playing', root: { visible: true }, hidden: [], modal: { close() {} },
    drag: { cancel() {}, update() {} }, exitButton: { flying: true, clear() {}, update() {} }, scene: { pose() {} }, coupling: { pose() {} }, delayedDrive: { pose() {} }, decoy: { pose() {} },
    resultContent: { update() {} }, layout() {}, redraw() {},
  });
  t.mock.getter(HudModal, 'top', () => flow.modal);
  t.mock.method(flow.puzzle, 'update', () => {
    for (const actor of flow.puzzle.survivors) actor.state = 'rescued';
    flow.puzzle.rescued = flow.puzzle.survivors.length;
    flow.puzzle.reward.set(new BigNumber('12'));
  });
  flow.update(1 / 60);
  assert.equal(flow.screen, 'playing');
  assert.equal(f.persisted().gems, '0', 'the final flyout is still buffered');
  flow.exitButton.flying = false;
  flow.update(1 / 60);
  assert.equal(flow.screen, 'result');
  assert.equal(f.persisted().gems, '1.2e1');
  assert.equal(flow.root.visible, true, 'the result stays visible until the player continues');
  assert.deepEqual(flights, [], 'return presentation waits for Continue');
  flow.update(1);
  assert.equal(flow.root.visible, true);
  flow.dismiss();
  assert.equal(flow.root.visible, false);
  assert.equal(f.persisted().gems, '1.2e1');
  assert.deepEqual(flights, ['1.2e1']);
  flow.dismiss();
  assert.deepEqual(flights, ['1.2e1']);
});

for (const [paid, expected] of [['0', '1.2e1'], ['5', '7e0'], ['11', '1e0'], ['12', undefined]] as const)
  test(`a fully collected exit shows only Continue and presents unpaid gems (previously paid: ${paid})`, async t => {
    const f = analyticsFixture(undefined, false);
    t.after(() => f.game.destroy());
    const rewards = new RescueRewards(f.game.inventory);
    rewards.claim(1, new BigNumber(paid));
    const { RescueMiniGame } = await import('../../src/ui/minigame/RescueMiniGame');
    const buttons = new Map<string, () => void>(), flights: string[] = [];
    let returned = false;
    const campaign = { visible: false };
    const flow = Object.assign(Object.create(RescueMiniGame.prototype), {
      puzzle: new RescuePuzzle(), best: new RescueBestReward(), rewards: progressPort(rewards), credited: new BigNumber(), attemptCredited: new BigNumber(), resultReward: new RescueResultReward(),
      ads: () => undefined, screen: 'playing', root: { visible: true }, hidden: [campaign], modal: { close() {} },
      drag: { cancel() {} }, exitButton: { clear() {} }, panel: { scale: { x: 1 } }, width: 390,
      kit: { panel() {} }, resultContent: { show() {} }, label() {},
      button(id: string, _text: string, _x: number, _y: number, _width: number, _color: string, activate: () => void) {
        buttons.set(id, activate);
      },
      redraw() { buttons.clear(); if (this.screen !== 'playing') this.drawPanel(); },
      onClose() { returned = true; },
      onReward(amount: BigNumber) {
        assert.equal(flow.active, false);
        assert.equal(campaign.visible, true);
        assert.equal(returned, true);
        flights.push(amount.toSaveString());
      },
    });
    flow.puzzle.rescued = 5;
    flow.showExit();
    assert.deepEqual([...buttons.keys()], ['exit', 'continue']);
    buttons.get('continue')!();
    assert.equal(flow.screen, 'playing');
    assert.equal(flow.active, true, 'Continue resumes an incomplete attempt');
    assert.deepEqual(flights, []);
    // The last rescue has arrived, but its animation has not opened automatic results yet.
    flow.puzzle.rescued = flow.puzzle.survivors.length;
    flow.puzzle.reward.set(new BigNumber('12'));
    flow.showExit();
    assert.deepEqual([...buttons.keys()], ['continue']);
    buttons.get('continue')!();
    assert.equal(flow.active, false, 'Continue leaves a fully collected puzzle');
    assert.equal(f.persisted().gems, '1.2e1');
    assert.equal(flights.length, expected ? 1 : 0);
    if (expected) assert.equal(BigNumber.fromSaveString(flights[0]).compareTo(BigNumber.fromSaveString(expected)), 0);
    const delivered = [...flights];
    flow.dismiss();
    assert.deepEqual(flights, delivered, 'repeated close cannot repeat a presentation');
  });

test('puzzle reward flyouts wait for the campaign HUD and consume their copied amount once', async () => {
  const { RescueRewardReturn } = await import('../../src/ui/minigame/RescueRewardReturn');
  const flights: string[] = [];
  const pending = new RescueRewardReturn({ play(source, amount) {
    assert.ok(Number.isFinite(source.getLocalBounds().minX));
    flights.push(amount.toSaveString());
  } });
  try {
    const reward = new BigNumber('5');
    pending.queue(reward);
    reward.set(0);
    for (let i = 0; i < 120; i++) pending.update(false, 720, 20, 10);
    assert.deepEqual(flights, [], 'hidden HUDs and venue transitions retain the reward');
    pending.queue(new BigNumber('3'));
    pending.update(true, 720, 20, 10);
    assert.deepEqual(flights, ['8e0']);
    pending.update(true, 720, 20, 10);
    pending.queue(BigNumber.ZERO);
    pending.update(true, 720, 20, 10);
    assert.deepEqual(flights, ['8e0']);
  } finally { pending.root.destroy(); }
});

test('reward flyouts retain whole icons after subtracting a previously credited reward', async () => {
  const { ringIcons } = await import('../../src/ui/RingFlyout');
  for (const [total, previous, icons] of [['12', '11', 1], ['12', '5', 7], ['12', '0', 8], ['12', '12', 0]] as const) {
    const delta = new BigNumber(total).sub(new BigNumber(previous));
    assert.equal(ringIcons(delta), icons);
  }
  assert.equal(ringIcons(new BigNumber('.9')), 0, 'actual fractions do not become whole gem icons');
});
