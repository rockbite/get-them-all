import assert from 'node:assert/strict';
import test from 'node:test';
import outpost from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import managers from '../../backend/lte/balances/tpb-b1/2/balance.json';
import standard from '../../backend/lte/balances/tpb-b2/1/balance.json';
import wrestling from '../../backend/lte/balances/tpb-mini-wrestling/1/balance.json';
import type { LteQuestClaim } from '../../src/analytics/LteQuest';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import type { EventContent } from '../../src/lte/content/types';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';

function setup(raw: unknown, commit = () => {}) {
  const balance = loadLteBalance(raw);
  const stations = balance.businesses.filter(b => balance.season.activeBusinessIds.includes(b.active.id))
    .sort((a, b) => a.visualSlot - b.visualSlot).map(b => ({ businessId: b.id }));
  const layoutId = levels.find(level => level.campaign && level.stations.length === stations.length)!.layoutId;
  const content = { balance, venue: { layoutId, stations }, stages: [], managers: new Map() } as unknown as EventContent;
  const economy = new EventEconomy({ content, commit, random: () => 0,
    gems: { gems: new BigNumber(), onChange: () => () => {} } });
  const claims: LteQuestClaim[] = [];
  economy.onQuestClaimed = claim => claims.push(claim);
  return { economy, claims, runtime: economy.runtime };
}

test('quest telemetry waits for the committed reward and survives a failed save and retry', () => {
  let fail = true;
  const { economy, claims, runtime } = setup(standard, () => {
    assert.equal(claims.length, 0);
    if (fail) throw Error('save failed');
  });
  assert.equal(economy.claimQuest('easy'), null);
  runtime.creditCollected('10000');
  const before = runtime.snapshot(0);
  assert.throws(() => economy.claimQuest('easy'), /save failed/);
  assert.deepEqual(runtime.snapshot(0), before);
  assert.deepEqual(claims, []);
  fail = false;
  const claim = economy.claimQuest('easy');
  assert.ok(claim?.box);
  assert.equal(economy.claimQuest('easy'), null);
  assert.deepEqual(claims, [{
    action: 'claimed', quest_id: 'mi-SW_goal_collect_currency_game_1.00e04', quest_number: 1,
    quest_lane: 'easy', quest_type: 'collect-idle-currency', quest_subject_id: null, quest_target: '10000',
    reward_currency: 'blue-cash', reward_amount: '15',
    reward_box_id: 'mi-SW_gacha_bronze', reward_box_kind: 'GoalBronze', reward_manager_id: null,
    reward_items: JSON.stringify([{ kind: 'blue-cash', amount: '15' }, { kind: 'manager-card', id: 'mi-SW_Global01', amount: '3' }]),
  }]);
});

test('each lane uses its own authored position, including gaps for auto-skipped goals', () => {
  const { economy, runtime, claims } = setup(outpost);
  runtime.setBusinessLevel('station-1', 50);
  runtime.setHostAutomation('station-1', true);
  economy.claimQuest('easy');
  runtime.creditCollected('400000');
  economy.claimQuest('medium');
  runtime.setBusinessLevel('station-1', 100);
  economy.claimQuest('easy');
  assert.deepEqual(claims.map(q => [q.quest_lane, q.quest_number, q.quest_id, q.reward_box_id]), [
    ['easy', 1, 'easy-1', 'asm-quest-gold'],
    ['medium', 1, 'medium-1', 'asm-quest-bronze'],
    ['easy', 5, 'easy-5', 'asm-quest-bronze'],
  ]);
  assert.equal(claims[2].quest_subject_id, 'station-1');
  assert.equal(claims[2].quest_target, '100');
});

test('a direct manager can be awarded alone or alongside a rolled box', () => {
  const single = setup(managers);
  single.runtime.setBusinessLevel('ev-LG_business01', 25);
  single.economy.claimQuest('easy');
  assert.equal(single.claims[0].reward_box_id, null);
  assert.equal(single.claims[0].reward_currency, undefined);
  assert.equal(single.claims[0].reward_manager_id, 'ev-LG_gen01_worker02');
  assert.deepEqual(JSON.parse(single.claims[0].reward_items), [{ kind: 'manager', id: 'ev-LG_gen01_worker02', amount: '1' }]);

  const { runtime, economy, claims } = setup(wrestling);
  const saved = runtime.snapshot(0);
  saved.goals.lanes.medium = { completed: 10, active: {
    goalId: runtime.balance.season.goalPools.medium[10], progress: '0', target: '650',
  } };
  runtime.restore(saved, 0);
  runtime.setBusinessLevel('MINI-Wrestling-B3', 650);
  economy.claimQuest('medium');
  assert.equal(claims[0].quest_number, 11);
  assert.equal(claims[0].reward_box_id, 'MINI-Wrestling Bronze Goal Crate');
  assert.equal(claims[0].reward_manager_id, 'MINI-Wrestling-W4');
  assert.deepEqual(JSON.parse(claims[0].reward_items), [
    { kind: 'manager-card', id: 'MINI-Wrestling-W1', amount: '4' },
    { kind: 'manager', id: 'MINI-Wrestling-W4', amount: '1' },
  ]);
});

test('a broken analytics callback cannot undo a claimed quest', t => {
  t.mock.method(console, 'warn', () => {});
  const { economy, runtime } = setup(standard);
  economy.onQuestClaimed = () => { throw Error('unavailable'); };
  runtime.creditCollected('10000');
  assert.ok(economy.claimQuest('easy')?.box);
  assert.equal(runtime.goals.getCompletedCount('easy'), 1);
  assert.equal(runtime.softCurrency.toFixed(), '15');
});

test('serialized loot keeps the exact runner quantity beyond the display precision', () => {
  const raw = structuredClone(standard);
  const crate = raw.crates.find(row => row.id === 'mi-SW_gacha_bronze')!;
  const amount = '12345678901234';
  const cash = crate.contents.find(row => row.kind.startsWith('SoftCurrency'))!;
  cash.quantityMin = cash.quantityMax = amount;
  const { economy, claims, runtime } = setup(raw);
  runtime.creditCollected('10000');
  economy.claimQuest('easy');
  assert.equal(runtime.softCurrency.toFixed(), amount);
  assert.equal(JSON.parse(claims[0].reward_items)[0].amount, amount);
});
