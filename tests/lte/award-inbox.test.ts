import assert from 'node:assert/strict';
import test from 'node:test';
import { analyticsFixture, maxedRun } from '../game/analyticsFixture';
import { AwardInbox } from '../../src/lte/awards/AwardInbox';
import { parseAward, parseAwardItem, type Award, type AwardItem } from '../../src/lte/contract/awards';

function gift(stage: number, items: AwardItem[]): Award {
  return { id: 'occ-0001.p-ani.s' + stage, occurrenceId: 'occ-0001', kind: 'stage', stage,
    rewardPack: 'main-managers-a@1', items, state: 'vested',
    vestedAt: '2026-12-04T10:00:00.000Z', expiresAt: '2027-01-06T10:00:00.000Z' };
}
const now = () => Date.parse('2026-12-07T10:05:00Z');
test('checkpoint precedes a new local grant; pending retries preserve the same grant', async () => {
  const fixture = analyticsFixture({ levelIndex: 3, gems: '1e1' });
  const award = gift(1, [{ kind: 'gems', amount: '20' }]);
  let checkpoints = 0, deliveries = 0;
  const inbox = new AwardInbox({ list: async () => ({ awards: [award], occurrences: {} }) },
    fixture.game.inventory, now, async () => {
      assert.equal(checkpoints, 1);
      assert.equal(fixture.persisted().gems, '3e1');
      assert.deepEqual(fixture.persisted().lteAwardsApplied, [award.id]);
      if (++deliveries === 1) throw Error('reply lost');
    }, async () => {
      checkpoints++;
      assert.equal(fixture.game.data.gems.toSaveString(), '1e1');
      assert.deepEqual(fixture.game.data.lteAwardsApplied, []);
    }, id => id === award.occurrenceId ? 'flood' : undefined);
  inbox.accept([award]);
  await assert.rejects(inbox.claim([award.id]), /reply lost/);
  await inbox.claim([award.id]);
  assert.equal(checkpoints, 1);
  assert.equal(deliveries, 2);
  assert.equal(fixture.persisted().gems, '3e1');
  assert.deepEqual(fixture.persisted().lteAwardsApplied, []);
  assert.deepEqual(fixture.events('gems').map(({ params: p }) =>
    [p.trans_type, p.origin_type, p.origin, p.value, p.game_context, p.lte_id, p.lte_name, JSON.parse(String(p.balance)).gems]),
    [['source', 'reward', 'lte_stage_reward', 20, 'lte', award.occurrenceId, 'flood', '30']]);
});

test('a failed checkpoint grants nothing and does not submit a claim', async () => {
  const fixture = analyticsFixture({ levelIndex: 3, gems: '1e1' });
  const award = gift(1, [{ kind: 'gems', amount: '20' }]);
  let deliveries = 0;
  const inbox = new AwardInbox({ list: async () => ({ awards: [], occurrences: {} }) },
    fixture.game.inventory, now, async () => { deliveries++; }, async () => { throw Error('checkpoint offline'); });
  inbox.accept([award]);
  await assert.rejects(inbox.claim([award.id]), /checkpoint offline/);
  assert.equal(fixture.game.data.gems.toSaveString(), '1e1');
  assert.deepEqual(fixture.game.data.lteAwardsApplied, []);
  assert.equal(deliveries, 0);
  assert.equal(inbox.status(award), 'ready');
});

test('expiry is checked again after waiting for the checkpoint', async () => {
  const fixture = analyticsFixture({ levelIndex: 3, gems: '1e1' });
  const award = gift(1, [{ kind: 'gems', amount: '20' }]);
  let time = now(), deliveries = 0;
  const inbox = new AwardInbox({ list: async () => ({ awards: [], occurrences: {} }) },
    fixture.game.inventory, () => time, async () => { deliveries++; },
    async () => { time = Date.parse(award.expiresAt); });
  inbox.accept([award]);
  assert.deepEqual(await inbox.claim([award.id]), [{ ok: false, reason: 'unknown-award' }]);
  assert.equal(fixture.game.data.gems.toSaveString(), '1e1');
  assert.deepEqual(fixture.game.data.lteAwardsApplied, []);
  assert.equal(deliveries, 0);
});

test('failed delivery keeps the exact local box results pending; restart saves them before completing', async () => {
  const fixture = analyticsFixture({ levelIndex: 3, gems: '2.45e2', cash: '1.35e3' });
  const rank: Award = { ...gift(0, [
    { kind: 'manager-cards', managerId: 'marine', count: 10 }, { kind: 'gems', amount: '60' },
    { kind: 'box', box: 'big', count: 1 },
  ]), kind: 'rank', place: 2, id: 'occ-0001.p-ani.rank', stage: undefined };
  const stage = gift(6, [{ kind: 'cash', amount: '150' }]);
  let offline = true, cloud: ReturnType<typeof fixture.persisted> | undefined;
  const server = new Map([rank, stage].map(a => [a.id, a]));
  const api = { list: async () => ({ awards: [...server.values()], occurrences: {} }) };
  const deliver = async () => {
    if (offline) throw Error('offline');
    cloud = fixture.persisted();
    for (const id of cloud.lteAwardsApplied) server.set(id, { ...server.get(id)!, state: 'delivered' });
  };
  const inbox = new AwardInbox(api, fixture.game.inventory, now, deliver, async () => {});
  await inbox.sync();
  fixture.controls.failingSave = true;
  await assert.rejects(inbox.claim([rank.id, stage.id]), /quota/);
  assert.deepEqual(fixture.game.data.lteAwardsApplied, []);
  assert.equal(fixture.events('gems').length, 0);
  fixture.controls.failingSave = false;
  await assert.rejects(inbox.claim([rank.id, stage.id, rank.id]), /offline/);
  const saved = fixture.persisted();
  assert.deepEqual(saved.lteAwardsApplied, [rank.id, stage.id]);
  assert.equal(saved.gems, '3.05e2');
  assert.equal(saved.cash, '1.5e3');
  assert.deepEqual(saved.managers.marine, { level: 1, cards: 9 });
  assert.equal(inbox.status(rank), 'pending');
  assert.equal(inbox.outstanding(), 2);
  assert.equal(cloud, undefined);
  offline = false;
  const reopened = new AwardInbox(api, fixture.reload().inventory, now, deliver, async () => {});
  assert.deepEqual((await reopened.sync()).map(a => a.id), [rank.id, stage.id]);
  assert.deepEqual(cloud!.managers, saved.managers);
  assert.deepEqual(fixture.persisted().lteAwardsApplied, []);
  assert.deepEqual(fixture.persisted().managers, saved.managers);
  assert.equal(reopened.outstanding(), 0);
  assert.deepEqual(await reopened.claim([rank.id]), [{ ok: false, reason: 'already-claimed' }]);
  assert.deepEqual(fixture.events('gems').map(({ params }) => [params.origin, params.lte_id, params.value]),
    [['lte_rank_reward', rank.occurrenceId, 60]]);
});
test('earned rewards can be claimed before the event unlock and unknown rewards wait whole', async () => {
  const fixture = analyticsFixture({ levelIndex: 0, gems: '1e1' });
  const inbox = new AwardInbox({ list: async () => ({ awards: [], occurrences: {} }) }, fixture.game.inventory, now, async () => {}, async () => {});
  const earned = gift(1, [{ kind: 'gems', amount: '20' }]);
  const unknown = parseAward({ ...earned, id: 'occ-0001.p-ani.s2', items: [...earned.items, { kind: 'future' }] });
  inbox.accept([earned, unknown]);
  const [claimed, unsupported] = await inbox.claim([earned.id, unknown.id]);
  assert.ok(claimed.ok);
  assert.deepEqual(unsupported, { ok: false, reason: 'needs-update' });
  assert.equal(fixture.persisted().gems, '3e1');
  assert.deepEqual(await inbox.claim([earned.id]), [{ ok: false, reason: 'already-claimed' }]);
  assert.throws(() => parseAwardItem({ kind: 'gems', amount: '1e4' }));
});
test('a level completed during a claim keeps the next venue and the reward on reload', async () => {
  const fixture = analyticsFixture({ run: maxedRun(0), gems: '0' });
  const { game } = fixture;
  let nextVenueRun: ReturnType<typeof game.run.snapshot> | undefined;
  game.wallet.earn(game.run.finishPrice);
  const award = gift(1, [{ kind: 'gems', amount: '20' }]);
  const inbox = new AwardInbox({ list: async () => ({ awards: [award], occurrences: {} }) },
    game.inventory, now, async () => {
      assert.deepEqual(fixture.persisted().lteAwardsApplied, [award.id]);
    }, async () => {
      assert.ok(game.finishLevel());
      nextVenueRun = structuredClone(game.data.run);
    });
  inbox.accept([award]);
  assert.ok((await inbox.claim([award.id]))[0].ok);
  assert.ok(game.levelFinished);
  const next = fixture.reload();
  assert.equal(next.levelIndex, 1);
  assert.equal(next.wallet.toSave(), '0');
  assert.deepEqual(next.run.snapshot(), nextVenueRun);
  assert.equal(next.data.gems.toSaveString(), '2e1');
  assert.deepEqual(next.data.lteAwardsApplied, []);
});

test('a committed claim with a lost reply recovers without granting again', async () => {
  const fixture = analyticsFixture({ levelIndex: 3, cash: '0' });
  let award = gift(1, [{ kind: 'cash', amount: '55' }]), attempts = 0;
  const inbox = new AwardInbox({ list: async () => ({ awards: [award], occurrences: {} }) }, fixture.game.inventory, now,
    async () => { award = { ...award, state: 'delivered' }; if (++attempts === 1) throw Error('connection dropped'); }, async () => {});
  await inbox.sync();
  await assert.rejects(inbox.claim([award.id]), /connection dropped/);
  const recovered = await inbox.sync();
  assert.equal(recovered[0].id, award.id);
  assert.deepEqual(fixture.persisted().lteAwardsApplied, []);
  assert.equal(fixture.persisted().cash, '5.5e1');
});
test('missing old receipts prune only after a complete list', async () => {
  const award = gift(1, [{ kind: 'cash', amount: '20' }]);
  const fixture = analyticsFixture({ levelIndex: 3, cash: '2e1', lteAwardsApplied: [award.id] });
  let fail = true;
  const inbox = new AwardInbox({ list: async () => {
    if (fail) throw Error('offline');
    return { awards: [], occurrences: {} };
  } }, fixture.game.inventory, () => Date.parse(award.expiresAt), async () => {}, async () => {});
  inbox.accept([award]);
  await assert.rejects(inbox.sync(), /offline/);
  assert.deepEqual(fixture.game.data.lteAwardsApplied, [award.id]);
  fail = false; await inbox.sync();
  assert.deepEqual(fixture.persisted().lteAwardsApplied, []);
});
