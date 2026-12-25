import assert from 'node:assert/strict';
import test from 'node:test';
import { levelForCity } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { analyticsFixture } from './analyticsFixture';

function maxedVisit(city: number, stop: number) {
  const level = levelForCity(stop - 1, city);
  const run = new LevelRun(level).snapshot();
  run.stations.fill(level.maxStationLevel);
  return { location: city - 1, levelIndex: stop - 1, venueLayout: 'itinerary', run,
    levelAdmitted: 10000, rings: '1e90' };
}

test('the tenth ordinary claim pays a gem across tracks, rejects stale quotes and captures its paid amount', () => {
  const f = analyticsFixture({ ...maxedVisit(1, 4), questPayouts: { fromVisit: 4, position: 8 } });
  const { game } = f;
  const [first, second, third] = game.quests.active();
  const oldQuote = game.questReward(first);
  assert.equal(oldQuote.currency, 'cash');
  assert.equal(oldQuote.amount.toIntegerString(), '2');
  const payments: string[] = [];
  game.onQuestCollected = (_quest, reward) => payments.push(reward.currency + ':' + reward.amount.toIntegerString());
  assert.ok(game.claimQuest(second, oldQuote));
  assert.equal(game.data.questPayouts.position, 9);
  assert.equal(game.questReward(first).currency, 'gems');
  assert.equal(game.questReward(third).currency, 'gems');
  assert.equal(game.claimQuest(third, oldQuote), false);
  const gemQuote = game.questReward(first);
  f.controls.failingSave = true;
  assert.throws(() => game.claimQuest(first, gemQuote), /quota/);
  assert.equal(game.data.questPayouts.position, 9);
  assert.deepEqual(game.quests.claimed, [second.id]);
  assert.deepEqual(payments, ['cash:2']);
  assert.equal(game.data.gems.toIntegerString(), '0');
  f.controls.failingSave = false;
  assert.ok(game.claimQuest(first, gemQuote));
  assert.equal(game.claimQuest(first, gemQuote), false);
  assert.equal(game.questReward(third).currency, 'cash');
  assert.ok(game.claimQuest(third, oldQuote));
  assert.deepEqual(payments, ['cash:2', 'gems:1', 'cash:2']);
  assert.deepEqual(f.events('quest').map(e => [e.params.reward_currency, e.params.reward_amount]),
    [['cash', '2e0'], ['gems', '1e0'], ['cash', '2e0']]);
  game.destroy();
  const resumed = f.reload();
  assert.deepEqual(resumed.data.questPayouts, { fromVisit: 4, position: 1 });
  assert.equal(resumed.data.cash.toIntegerString(), '4');
  assert.equal(resumed.data.gems.toIntegerString(), '1');
  const [fourth] = resumed.quests.active();
  assert.equal(resumed.questReward(fourth).currency, 'cash');
  resumed.destroy();
});

test('a legacy player finishes the quoted venue and starts the ten-claim schedule at the next career visit', () => {
  const f = analyticsFixture(maxedVisit(2, 7));
  const { game } = f;
  assert.deepEqual(game.data.questPayouts, { fromVisit: 15, position: 0 });
  const [gem, cash] = game.quests.active();
  assert.equal(game.questReward(gem).currency, 'gems');
  assert.equal(game.questReward(cash).amount.toIntegerString(), '15');
  assert.ok(game.claimQuest(cash));
  assert.equal(game.data.questPayouts.position, 0);
  assert.ok(game.finishLevel());
  game.destroy();
  const resumed = f.reload();
  assert.equal(resumed.data.location, 2);
  assert.equal(resumed.levelIndex, 0);
  assert.deepEqual(resumed.data.questPayouts, { fromVisit: 15, position: 0 });
  assert.equal(resumed.questReward(resumed.quests.active()[0]).amount.toIntegerString(), '2');
  assert.equal(resumed.data.cash.toIntegerString(), '165');
  resumed.destroy();
});

test('all new career venues after the first three share one ordinary-claim counter, excluding Finish', () => {
  const intro = analyticsFixture();
  assert.deepEqual(intro.game.data.questPayouts, { fromVisit: 4, position: 0 });
  intro.game.jumpToLevel(2);
  for (const quest of intro.game.quests.active()) {
    assert.ok(['1', '15'].includes(intro.game.questReward(quest).amount.toIntegerString()));
  }
  intro.game.jumpToLevel(3);
  assert.deepEqual(intro.game.data.questPayouts, { fromVisit: 4, position: 0 });
  intro.game.jumpToLevel(4);
  assert.equal(intro.game.data.questPayouts.position, 7); // 27 ordinary claims simulated at stop four.
  intro.game.jumpToLevel(3);
  assert.equal(intro.game.data.questPayouts.position, 0);
  intro.game.destroy();

  const f = analyticsFixture({ ...maxedVisit(1, 7), questPayouts:{ fromVisit: 4, position: 9 } });
  assert.ok(f.game.finishLevel());
  assert.equal(f.game.data.questPayouts.position, 9);
  f.game.continueToNextLevel();
  assert.equal(f.game.questReward(f.game.quests.active()[0]).currency, 'gems');
  f.game.destroy();
  const reloaded = f.reload();
  assert.equal(reloaded.data.questPayouts.position, 9);
  assert.equal(reloaded.questReward(reloaded.quests.active()[0]).currency, 'gems');
  reloaded.destroy();
});

test('twenty ordinary claims pay two gems and thirty-six green independently of quest index', () => {
  const f = analyticsFixture({ ...maxedVisit(1, 4), questCashFirst: true, questPayouts: { fromVisit: 4, position: 0 } });
  const { game } = f;
  for (let receipt = 1; receipt <= 20; receipt++) {
    const quest = game.quests.active().filter(card => card.id !== 'finish').at(-1)!;
    assert.equal(game.questReward(quest).currency, receipt % 10 === 0 ? 'gems' : 'cash');
    assert.ok(game.claimQuest(quest));
  }
  assert.equal(game.data.gems.toIntegerString(), '2');
  assert.equal(game.data.cash.toIntegerString(), '36');
  assert.equal(game.data.questPayouts.position, 0);
  game.destroy();
});

test('jumping forward preserves the actual carry from earlier partially claimed venues', () => {
  const f = analyticsFixture({ ...maxedVisit(1, 5), questPayouts: { fromVisit: 4, position: 3 } });
  // The preceding venue gave three ordinary receipts. The cheat simulates all 34 receipts at stop five.
  const quest = f.game.quests.active()[0];
  assert.ok(f.game.claimQuest(quest));
  f.game.jumpToLevel(5);
  assert.equal(f.game.data.questPayouts.position, 7);
  f.game.destroy();
});
