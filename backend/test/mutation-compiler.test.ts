import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { compileMutations } from '../src/mutations/compiler';
import { prepareBalanceLaunch } from '../../src/game-data/balance/launch';
import { activateBalance } from '../../src/game-data/balance/runtime';
import { bundledBalance } from '../../src/game-data/balance/source';
import { bonusPuzzleAfterLevel } from '../../src/game/minigame/BonusLevel';
const source = (key: string, code: string) => `export const metadata={apiVersion:1,key:'${key}',name:'Test',description:'Fixture'};
export default function mutate(data,context){${code}}`;

test('the uploadable puzzle mutation enables player progression through the ten bonus puzzles', async t => {
  t.after(() => activateBalance(bundledBalance));
  const script = await readFile(new URL('../../mutations/puzzle.mutation.js', import.meta.url), 'utf8');
  const { artifact, metadata } = await compileMutations([script]);
  assert.equal(metadata[0].key, 'puzzle');
  assert.deepEqual(artifact.changes, [{ path: ['puzzle', 'enabled'], before: false, after: true }]);
  assert.equal(bonusPuzzleAfterLevel(2, []), undefined);
  (await prepareBalanceLaunch(artifact))();
  const accepted: number[] = [];
  for (let id = 1; id <= 10; id++) {
    assert.equal(bonusPuzzleAfterLevel(id + 1, accepted), id);
    assert.equal(bonusPuzzleAfterLevel(id + 20, accepted), id);
    accepted.push(id);
  }
  for (const level of [1, 12, 13, 100]) assert.equal(bonusPuzzleAfterLevel(level, accepted), undefined);
  (await prepareBalanceLaunch(undefined))();
  assert.equal(bonusPuzzleAfterLevel(2, []), undefined);
});

test('level-three example compiles an additional gem upgrade without changing existing shop rows', async () => {
  const script = await readFile(new URL('../../mutations/examples/level-3-gem-speed.mutation.js', import.meta.url), 'utf8');
  const { artifact } = await compileMutations([script]);
  assert.deepEqual(artifact.changes, [{ path: ['campaignUpgrades'], before: [], after: [
    { id: 'mutation-level-3-gem-speed', campaignLevel: 3, position: 7, gems: '1e1', walkSpeed: 3 },
  ] }]);
});

test('the Outpost script compiles all three scoped level profiles and rejects malformed profiles', async () => {
  const script = await readFile(new URL('../../mutations/outpost-campaign.mutation.js', import.meta.url), 'utf8');
  const { artifact, metadata } = await compileMutations([script]);
  assert.equal(metadata[0].key, 'outpost-campaign');
  assert.deepEqual(artifact.changes.map(row => row.path), [['campaignLevels']]);
  const profiles = artifact.changes[0].after as { campaignLevel: number; maxStationLevel: number; finishPrice: string;
    upgradePrices?: { id: string; price: string }[]; upgradeProfits?: { id: string; value: number }[] }[];
  assert.equal(profiles.length, 3);
  assert.equal(profiles[0].campaignLevel, 4);
  assert.equal(profiles[0].maxStationLevel, 100);
  assert.equal(profiles[0].finishPrice, '6e12');
  assert.equal(profiles[1].campaignLevel, 5);
  assert.equal(profiles[1].maxStationLevel, 150);
  assert.equal(profiles[1].finishPrice, '1.3e19');
  assert.equal(profiles[1].upgradePrices!.length, 52);
  assert.equal(profiles[1].upgradePrices!.find(row => row.id === 'all-value-1')!.price, '1.473333323e13');
  assert.equal(profiles[2].campaignLevel, 6);
  assert.equal(profiles[2].maxStationLevel, 150);
  assert.equal(profiles[2].finishPrice, '3.24e22');
  assert.equal(profiles[2].upgradePrices!.length, 60);
  assert.deepEqual(profiles[2].upgradeProfits, [{ id: 'c-value-10-4', value: 5 }, { id: 'e-value-3-1', value: 10 }]);
  await assert.rejects(compileMutations([script.replace('maxStationLevel: 100', 'maxStationLevel: 101')]), /cap or cost growth/);
  await assert.rejects(compileMutations([script.replace("'all-value-1': '13000000000000'", "'unknown-row': '13000000000000'")]), /offered shop rows/);
  await assert.rejects(compileMutations([script.replace("{ id: 'c-value-10-4', value: 5 }", "{ id: 'all-value-1', value: 5 }")]), /local-profit rows/);
});

test('compiler runs ordered scripts deterministically with shared BigNumber arithmetic', async () => {
  const sources = [source('first-change', "data.economy.firstRankPrice=context.amount('9e1000').toSaveString();"),
    source('second-change', "data.economy.firstRankPrice=context.amount(data.economy.firstRankPrice).mul(context.amount('2')).toSaveString();")];
  const a = await compileMutations(sources), b = await compileMutations(sources);
  assert.deepEqual(a.artifact, b.artifact);
  assert.equal(a.artifact.changes[0].after, '1.8e1001');
  assert.equal(a.versions.length, 2);
});
test('compiler rejects async, ambient access, invalid structure and a sequence that cancels itself', async () => {
  for (const code of ['data.shops.pop();', 'data.ads.start.campaignVenue=-1;', 'Math.random();', 'Date.now();',
    "return Promise.resolve();", "data.economy.firstRankPrice=3;", "data.shops[0].restaurant='changed';"])
    await assert.rejects(compileMutations([source('bad-change', code)]));
  await assert.rejects(compileMutations([source('change-up', 'data.difficulty.priceMultiplier=2;'),
    source('change-back', 'data.difficulty.priceMultiplier=1;')]), /no final effect/);
  await assert.rejects(compileMutations([source('no-change', '')]), /effective change/);
});
test('a nonterminating mutation is interrupted without blocking the API thread', async () => {
  let ticked = false;
  const timer = setTimeout(() => { ticked = true; }, 50);
  try { await assert.rejects(compileMutations([source('forever-loop', 'while(true){}')])); }
  finally { clearTimeout(timer); }
  assert.equal(ticked, true);
});
