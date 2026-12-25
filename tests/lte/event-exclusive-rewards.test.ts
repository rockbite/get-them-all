import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { managerCard } from '../../src/game/managers/ManagerEconomy';
import { rewardPayload } from '../../src/game/rewards/RewardPayload';
import { AwardInbox } from '../../src/lte/awards/AwardInbox';
import { parseAward, type Award } from '../../src/lte/contract/awards';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { exclusiveRotation } from '../../src/lte/content/exclusiveRotation';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { readSkin } from '../../src/lte/content/readSkin';
import { rankReward, rewardPackIssues, stageReward } from '../../src/lte/content/rewards';
import { validateEventContent } from '../../src/lte/content/validate';
import type { RewardPackDoc } from '../../src/lte/content/types';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime/balance';
import { analyticsFixture } from '../game/analyticsFixture';

const read = (file: string) => JSON.parse(readFileSync(new URL('../../backend/lte/' + file, import.meta.url), 'utf8'));

test('the original exclusive packs added one level at the last stage and top three places', () => {
  assert.equal(new Set(exclusiveRotation.map(event => event.manager)).size, 9);
  const ledger = read('published.json').entries as { id: string; version: number; kind: string }[];
  const firstExclusivePins = exclusiveRotation.map(event => {
    if (event.skin === 'zombie-outbreak')
      return { ...event, skinVersion: 2, balance: 'tpb-mini-leftbehind@1', packVersion: 3 };
    if (event.skin === 'alien-pickup')
      return { ...event, skinVersion: 3, balance: 'tpb-genericparty@1', packVersion: 2 };
    return event;
  });
  for (const event of firstExclusivePins) {
    const pack = readRewardPack(read('reward-packs/' + event.pack + '/' + event.packVersion + '/pack.json'));
    const previous = readRewardPack(read('reward-packs/' + event.pack + '/' + (event.packVersion - 1) + '/pack.json'));
    const skin = readSkin(read('skins/' + event.skin + '/' + event.skinVersion + '/skin.json'));
    const [id, version] = event.balance.split('@');
    const balance = loadLteBalance(read('balances/' + id + '/' + version + '/balance.json'));
    assert.ok(ledger.some(entry => entry.kind === 'reward-pack' && entry.id === pack.id && entry.version === pack.version));
    const catalog = (n: number) => read('client-catalogs/' + n + '.json');
    assert.deepEqual(validateEventContent(skin, balance, pack, catalog, 200), []);
    assert.deepEqual(validateEventContent(skin, balance, previous, catalog, 200), []);
    assert.ok(rewardPackIssues(pack, clientCatalog, 'other-event').length);
    const prize = { kind: 'event-manager-level', managerId: event.manager };
    for (let i = 1; i <= pack.stages.length; i++)
      assert.deepEqual(stageReward(pack, i), [...(i === pack.stages.length ? [prize] : []), ...stageReward(previous, i)]);
    for (let place = 1; place <= 200; place++)
      assert.deepEqual(rankReward(pack, place), [...(place <= 3 ? [prize] : []), ...rankReward(previous, place)]);
    assert.ok(rewardPayload({ kind: 'manager-cards', managerId: event.manager, count: 1 }).unavailable);
  }
});

test('the Zombie rotation pays the campaign prizes at the 20 authored reward positions across 50 stages', () => {
  const event = exclusiveRotation.find(row => row.skin === 'zombie-outbreak')!;
  const [id, version] = event.balance.split('@');
  const balance = loadLteBalance(read(`balances/${id}/${version}/balance.json`));
  const skin = readSkin(read(`skins/${event.skin}/${event.skinVersion}/skin.json`));
  const pack = readRewardPack(read(`reward-packs/${event.pack}/${event.packVersion}/pack.json`));
  const previous = readRewardPack(read('reward-packs/zombie-outbreak-managers/3/pack.json'));
  const catalog = (n: number) => read('client-catalogs/' + n + '.json');
  assert.deepEqual(validateEventContent(skin, balance, pack, catalog, 200), []);
  const published = read('published.json').entries as { kind: string; id: string; version: number }[];
  const pins = [
    ['balance', id, Number(version)],
    ['skin', skin.id, skin.version],
    ['reward-pack', pack.id, pack.version],
  ] as const;
  for (const [kind, part, v] of pins) {
    assert.ok(published.some(entry => entry.kind === kind && entry.id === part && entry.version === v));
  }
  assert.equal(balance.settings.milestoneThresholds.length, 50);
  assert.equal(pack.stages.length, 50);
  const prizeStages = pack.stages.flatMap((row, index) => row.items.length ? [index + 1] : []);
  assert.deepEqual(prizeStages, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 18, 22, 25, 28, 32, 35, 40, 45, 50]);
  assert.throws(() => readRewardPack({ ...pack, requiresCatalog: 12 }), /catalog 13/);
  assert.throws(() => readRewardPack({ ...pack, ranks: [{ from: 1, to: 200, items: [] }] }));
  assert.deepEqual(pack.ranks, previous.ranks);
  assert.deepEqual(pack.stages.at(-1), previous.stages.at(-1));
  const totals = (pack: RewardPackDoc) => {
    const byItem: Record<string, BigNumber> = {};
    for (const { items } of pack.stages) {
      for (const item of items) {
        const key = [item.kind, 'box' in item ? item.box : 'managerId' in item ? item.managerId : ''].join('/');
        const quantity = 'amount' in item ? item.amount : String('count' in item ? item.count : 1);
        (byItem[key] ??= new BigNumber()).add(new BigNumber(quantity));
      }
    }
    return Object.fromEntries(Object.entries(byItem).map(([key, amount]) => [key, amount.toIntegerString()]));
  };
  assert.deepEqual(totals(pack), totals(previous));
});

function award(occurrence: string, kind: 'stage' | 'rank'): Award {
  return parseAward({ id: occurrence + '.' + kind, occurrenceId: occurrence, kind, stage: 10, place: 3,
    rewardPack: 'flash-freeze-managers@2', items: [{ kind: 'event-manager-level', managerId: 'frost-medic' }],
    state: 'vested', vestedAt: '2026-12-02T18:55:00.000Z', expiresAt: '2027-02-02T18:55:00.000Z' });
}

test('either path unlocks, both level up, claim is atomic and redelivering either receipt cannot double-grant', async () => {
  for (const first of ['rank', 'stage'] as const) {
    const other = first === 'stage' ? 'rank' : 'stage';
    const fixture = analyticsFixture({ levelIndex: 3, managers: {}, cash: '0' });
    const clock = () => Date.parse('2026-12-03T18:55:00.000Z');
    const server = new Map<string, Award>();
    const api = { list: async () => ({ awards: [...server.values()], occurrences: {} }) };
    const deliver = async () => {
      for (const id of fixture.game.data.lteAwardsApplied) {
        const row = server.get(id); if (row) server.set(id, { ...row, state: 'delivered' });
      }
    };
    const inbox = new AwardInbox(api, fixture.game.inventory, clock, deliver, async () => {});
    const a = award('occ-0001', first), b = award('occ-0001', other);
    inbox.accept([a, b]);
    server.set(a.id, a); server.set(b.id, b);
    fixture.controls.failingSave = true;
    await assert.rejects(inbox.claim([a.id, b.id]), /quota/);
    assert.equal(fixture.game.data.managers['frost-medic'], undefined);
    fixture.controls.failingSave = false;
    assert.ok((await inbox.claim([a.id]))[0].ok);
    assert.deepEqual(fixture.persisted().managers['frost-medic'], { level: 1, cards: 0 });
    const reopened = new AwardInbox(api, fixture.reload().inventory, clock, deliver, async () => {});
    const rerun = award('occ-0002', 'stage');
    reopened.accept([server.get(a.id)!, b, rerun]);
    assert.deepEqual(await reopened.claim([a.id]), [{ ok: false, reason: 'already-claimed' }]);
    assert.ok((await reopened.claim([b.id]))[0].ok);
    assert.deepEqual(fixture.persisted().managers['frost-medic'], { level: 2, cards: 0 });
    assert.ok((await reopened.claim([rerun.id]))[0].ok);
    assert.deepEqual(fixture.persisted().managers['frost-medic'], { level: 3, cards: 0 });
    assert.equal(fixture.persisted().cash, '0');
  }
});

test('capped copies improve an owned exclusive and convert to campaign cash when none can advance', () => {
  const account = { managers: { 'frost-medic': { level: 10, cards: 0 }, 'ufo-spotter': { level: 9, cards: 0 } },
    cash: new BigNumber(), gems: new BigNumber() };
  const reward = rewardPayload({ kind: 'event-manager-level', managerId: 'frost-medic' });
  const position = { city: 1, clearedVenues: 3 };
  assert.deepEqual(reward.grant!(account, position, Math.random), { kind: 'event-manager-level', managerId: 'ufo-spotter', level: 10 });
  assert.equal(managerCard(account, 'ufo-spotter').level, 10);
  assert.equal(reward.grant!(account, position, Math.random).kind, 'cash');
  assert.equal(account.cash.compareTo(new BigNumber('300')), 0);
  assert.equal(Object.keys(account.managers).length, 2);
});
