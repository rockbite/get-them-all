import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { venueEntry } from '../../src/game/economy/VenueEntry';
import { dailyQuestRules } from '../../src/game/daily-quests/DailyQuestData';
import { TransitLedger } from '../../src/lte/economy/TransitLedger';
import type { EventSave } from '../../src/lte/save/EventSave';
import { loadLteBalance, LteRuntime } from '../../vendor/lte-runner/src/runtime';
import { digest, newToken } from '../src/admin/auth';
import { openingCampaign } from '../src/players/openingCampaign';
import { joinOccurrence } from '../src/competition/joinOccurrence';
import { competitionFixture } from './competitionFixture';

const source = 'p-concurrent1', destination = 'p-concurrent2', occurrence = 'occ-0001';

async function fixture(t: TestContext) {
  const { app, ctx, clock, close } = await competitionFixture();
  t.after(close);
  const { db } = ctx, now = +clock.now();
  ctx.config.playerDataOperators = ['support'];
  const token = newToken(), csrf = newToken();
  await db.query("INSERT INTO admin_users(username,created_at) VALUES('support',now())");
  await db.query("INSERT INTO admin_sessions(token_hash,username,csrf_token,created_at,expires_at) VALUES($1,'support',$2,now(),'infinity')",
    [digest(token), csrf]);
  const o = (await ctx.calendar.occurrence(occurrence))!;
  const balance = loadLteBalance((await ctx.content.load('balance', o.balance.id, o.balance.version)).json);
  function makeSave(playerId: string) {
    const runner = new LteRuntime(balance).snapshot(now);
    const event: EventSave = {
      version: 1, playerId, occurrenceId: occurrence, lifecycle: 'joined', endsAtMs: +o.endsAt, paidThroughMs: now,
      content: { skin: o.skin, balance: o.balance, rewardPack: o.rewardPack }, score: { accepted: '0', acceptedAtMs: 0 },
      economy: { version: 1, runner, adBoostSecondsLeft: 0, blueCashAdSecondsLeft: 0,
        transit: new TransitLedger(runner.businesses.length, () => {}).snapshot() },
    };
    const campaign = { ...openingCampaign(now), ...venueEntry(2, 2, now), levelPeakRings: '0', levelSpentRings: '0',
      gems: playerId === source ? '1.8e2' : '9.9e2' };
    return { version: 1, profile: { name: playerId === source ? 'Atlas' : 'Birch', avatar: 'pilot' }, campaign, events: [event] };
  }
  const a = makeSave(source), b = makeSave(destination);
  type Snapshot = ReturnType<typeof makeSave>;
  const save = (id: string, snapshot: Snapshot) => db.query(
    'UPDATE players SET backup=$1,backup_revision=backup_revision+1,backup_time=$2 WHERE id=$3', [snapshot, clock.now(), id]);
  const read = async (id = destination) => (await db.query(
    'SELECT backup,backup_revision,deleted_at FROM players WHERE id=$1', [id])).rows[0];
  async function post(path: string, data: Record<string, string>, status = 200) {
    const res = await app.inject({ method: 'POST', url: '/admin/players/' + destination + '/data/' + path,
      cookies: { lte_admin: token }, payload: { csrf, ...data } });
    assert.equal(res.statusCode, status, res.body.match(/<pre>(.*?)<\/pre>/)?.[1] ?? res.body.slice(0, 120));
    return res.body;
  }
  const preview = async (status = 200) => post('copy/preview', { copyFrom: source, reason: 'Support copy',
    revision: String((await read()).backup_revision) }, status);
  const confirm = (page: string, status = 200) => post('confirm', { destination, confirm: 'yes',
    id: page.match(/name="id" value="([^"]+)"/)![1], requestHash: page.match(/name="requestHash" value="([^"]+)"/)![1] }, status);
  async function undo() {
    const action = (await db.query("SELECT id FROM player_data_actions WHERE operation='copy' ORDER BY id DESC LIMIT 1")).rows[0];
    await confirm(await post('restore/preview', { source: String(action.id), reason: 'Undo copy',
      revision: String((await read()).backup_revision) }));
  }
  return { ctx, clock, db, now, a, b, save, read, preview, confirm, undo };
}

test('a lifted ban skips only the disqualified occurrence and invalidates the previous preview', async t => {
  const h = await fixture(t);
  Object.assign(h.a.campaign, { consumableStock: { superDoor: '4e0' } });
  await h.save(source, h.a);
  const stale = await h.preview();
  await h.db.query(`WITH ended AS (INSERT INTO player_bans(player_id,scope,reason,operator,started_at,ended_at)
    VALUES($1,'online','Fixture','support',now(),now()) RETURNING id)
    INSERT INTO support_disqualifications SELECT $2,$1,id FROM ended`, [destination, occurrence]);
  await h.confirm(stale, 409);
  await h.db.query('DELETE FROM bucket_members WHERE player_id=$1', [destination]);
  assert.equal((await h.read()).backup, null);
  const page = await h.preview();
  assert.match(page, /Event skipped/);
  assert.match(page, /occ-0001[^<]*skip[^<]*cannot participate[^<]*rest of this occurrence/i);
  await h.confirm(page);
  const copied = (await h.read()).backup;
  assert.equal(copied.campaign.gems, h.a.campaign.gems);
  assert.equal(copied.campaign.consumableStock.superDoor, '4e0');
  assert.deepEqual(copied.events, []);
  await h.save(destination, h.b);
  const original = (await h.read()).backup.events[0];
  await h.confirm(await h.preview());
  const events: EventSave[] = (await h.read()).backup.events;
  assert.deepEqual(events.find(e => e.occurrenceId === occurrence), original);
  assert.equal((await h.db.query('SELECT 1 FROM support_disqualifications WHERE player_id=$1', [destination])).rowCount, 1);
  assert.equal((await h.read(source)).backup_revision, 1);

  // The calendar allows only one active occurrence. Eligibility resumes at the next window.
  const other = 'occ-0002';
  await h.db.query(`INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,
    reward_pack_id,reward_pack_version,created_at,updated_at)
    SELECT $1,state,ends_at,ends_at + interval '1 hour',skin_id,skin_version,balance_id,balance_version,
    reward_pack_id,reward_pack_version,created_at,updated_at FROM occurrences WHERE id=$2`, [other, occurrence]);
  h.clock.set(new Date(h.now + 3600000));
  await joinOccurrence(h.ctx, other, source);
  const next = structuredClone(h.a.events[0]);
  next.occurrenceId = other;
  next.endsAtMs += 3600000;
  next.paidThroughMs = next.economy.runner.savedAtMs = +h.clock.now();
  h.a.events.push(next);
  await h.save(source, h.a);
  await h.confirm(await h.preview());
  const later: EventSave[] = (await h.read()).backup.events;
  assert.equal(later.find(e => e.occurrenceId === other)?.playerId, destination);
  assert.deepEqual(later.find(e => e.occurrenceId === occurrence), original);
});

function completedBoard(now: number) {
  const reward = { kind: 'gems', amount: '1e0' };
  return { day: now, dayNumber: 1, nextResetAt: now + 86400000, venue: 5, bonus: reward,
    bonusClaimed: false, rerollUsed: false, rerollReceipts: [],
    quests: dailyQuestRules.pool.slice(0, 5).map(({ id }, i) => ({ id, slot: i + 1, assignedAt: now,
      fromReroll: false, target: '1e0', progress: '1e0', completedAt: now, claimedAt: undefined, reward })) };
}

test('undo removes all five unclaimed daily rewards and restores SQL NULL without deleting the player', async t => {
  const h = await fixture(t);
  h.a.events = [];
  h.a.campaign.dailyQuests = completedBoard(h.now);
  await h.save(source, h.a);
  await h.confirm(await h.preview());
  assert.equal((await h.read()).backup.campaign.dailyQuests.quests.length, 5);
  await h.undo();
  assert.deepEqual(await h.read(), { backup: null, backup_revision: 2, deleted_at: null });
  // A routine sync of already-consumed source slots is not a destination claim.
  Object.assign(h.a.campaign.dailyQuests.quests[0], { claimedAt: h.now });
  await h.save(source, h.a);
  await h.confirm(await h.preview());
  await h.save(destination, (await h.read()).backup);
  await h.undo();
  assert.equal((await h.read()).backup, null);
});

test('empty undo keeps later claims and purchases but clears unclaimed copied completions', async t => {
  const h = await fixture(t);
  h.a.events = [];
  h.a.campaign.dailyQuests = completedBoard(h.now);
  await h.save(source, h.a);
  await h.confirm(await h.preview());
  const { backup } = await h.read();
  backup.campaign.dailyQuests.quests[0].claimedAt = h.now + 1;
  backup.campaign.permanentProfitReceipt = 'mock-profit';
  await h.save(destination, backup);
  await h.undo();
  const { campaign } = (await h.read()).backup;
  assert.equal(campaign.permanentProfitReceipt, 'mock-profit');
  assert.equal(campaign.dailyQuests.quests[0].claimedAt, h.now + 1);
  for (const q of campaign.dailyQuests.quests.slice(1)) {
    assert.equal(q.completedAt, undefined);
    assert.equal(q.progress, '0');
  }
});

test('invalid resting passengers, seat overflow and invalid transit balances reject preview and confirmation', async t => {
  const h = await fixture(t);
  await h.save(source, h.a);
  const valid = await h.preview();
  const economy = h.a.events[0].economy;
  economy.restingLoads = economy.transit.pots.map((_, i) => i ? 0 : 1);
  await h.save(source, h.a);
  assert.match(await h.preview(409), /resting|passenger/i);
  await h.confirm(valid, 409);
  economy.transit.pots[0] = ['100', '1'];
  economy.restingLoads[0] = 999999;
  await h.save(source, h.a);
  assert.match(await h.preview(409), /seat|passenger/i);
  economy.restingLoads[0] = 1;
  await h.save(source, h.a);
  await h.preview();
  economy.transit.pots[0] = ['-1', '1'];
  await h.save(source, h.a);
  assert.match(await h.preview(409), /transit/i);
  assert.equal((await h.read()).backup, null);
  assert.equal((await h.db.query('SELECT 1 FROM player_data_actions')).rowCount, 0);
});

test('blue-cash cooldown follows the destination receipt through copy and undo', async t => {
  const h = await fixture(t);
  const owner = h.b.events[0].economy;
  owner.lastBlueCashAdGrant = 'blue/mock';
  owner.blueCashAdSecondsLeft = 120;
  await h.save(source, h.a);
  await h.save(destination, h.b);
  await h.confirm(await h.preview());
  const { backup } = await h.read();
  assert.equal(backup.events[0].economy.blueCashAdSecondsLeft, 120);
  assert.equal(backup.events[0].economy.lastBlueCashAdGrant, 'blue/mock');
  backup.events[0].economy.blueCashAdSecondsLeft = 65;
  await h.save(destination, backup);
  await h.undo();
  const restored = (await h.read()).backup.events[0].economy;
  assert.equal(restored.blueCashAdSecondsLeft, 65);
  assert.equal(restored.lastBlueCashAdGrant, 'blue/mock');
});
