/** Local-only reward audit. Run with node --env-file=dev.env --import tsx perf/bucketRewards.ts. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { readConfig } from '../src/config';
import { createContext } from '../src/context';
import { createDraft, mutateOccurrence } from '../src/admin/occurrences';
import { transaction } from '../src/platform/db';
import { currentMonsterPin } from '../../src/lte/content/currentMonsterSkin';
import { canonicalThreshold, compareCanonical } from '../../src/lte/content/canonicalThreshold';
import { readRewardPack } from '../../src/lte/content/readRewardPack';

const config = readConfig(process.env);
assert.equal(config.env, 'local', 'This tool only writes local test data');
assert.equal(new URL(config.databaseUrl).hostname, '127.0.0.1', 'A loopback database is required');
const [action, argument, countArgument] = process.argv.slice(2);
assert.ok(['prepare', 'populate', 'audit', 'watch'].includes(action),
  'Usage: prepare [bucketCount] | populate occurrenceId [bucketCount] | audit occurrenceId | watch occurrenceId');
const ctx = await createContext(config);
ctx.log.level = 'warn';
const stateDir = new URL('../../.local-lte/', import.meta.url);

async function occurrence(id: string) {
  const { rows: [row] } = await ctx.db.query('SELECT * FROM occurrences WHERE id=$1', [id]);
  assert.ok(row, 'Unknown occurrence ' + id);
  return row;
}

async function populate(id: string, count: number, leavePlayerSeat: boolean) {
  assert.ok(Number.isSafeInteger(count) && count >= 1 && count <= 9999, 'Expected 1..9999 buckets');
  const row = await occurrence(id);
  assert.ok(['scheduled', 'active'].includes(row.state) && row.ends_at > ctx.clock.now(), 'Event must still be open');
  assert.equal((await ctx.db.query('SELECT 1 FROM buckets WHERE occurrence_id=$1 LIMIT 1', [id])).rowCount, 0,
    'Use an empty event so existing players are never overwritten');
  const balance = await ctx.content.load('balance', row.balance_id, row.balance_version);
  const thresholds = (balance.json as { settings: { milestoneThresholds: string[] } }).settings.milestoneThresholds;
  const qualifyingScore = canonicalThreshold(thresholds[0]);
  const highScore = canonicalThreshold(thresholds.at(-1)!);
  // Seed stored memberships directly to isolate finalization cost from signup/join load.
  // Scores remain canonical strings; no progression value is converted to a JS number.
  for (let first = 1; first <= count; first += 20) {
    const last = Math.min(count, first + 19), now = ctx.clock.now();
    await transaction(ctx.db, async tx => {
      const args = [id, first, last, now, leavePlayerSeat ? count : 0];
      await tx.query(`INSERT INTO buckets(id,occurrence_id,bucket_no,capacity,member_count,revision,created_at)
        SELECT $1||'/b-'||lpad(n::text,4,'0'),$1,n,180,CASE WHEN n=$5 THEN 179 ELSE 180 END,1,$4
        FROM generate_series($2::integer,$3::integer) n`, args);
      await tx.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
        SELECT 'p-'||replace($1,'-','')||'b'||n||'s'||slot,gen_random_uuid(),decode(repeat('01',32),'hex'),'web','0.1.21',$4
        FROM generate_series($2::integer,$3::integer) n CROSS JOIN generate_series(1,180) slot
        WHERE n<>$5 OR slot<180`, args);
      await tx.query(`INSERT INTO bucket_members(occurrence_id,player_id,bucket_id,slot_no,display_name,avatar_seed,
        joined_at,score,score_revision)
        SELECT $1,'p-'||replace($1,'-','')||'b'||n||'s'||slot,$1||'/b-'||lpad(n::text,4,'0'),slot,
          'Test walker '||slot,0,$4,CASE WHEN n=$5 THEN '0' WHEN slot<=10 THEN $7 WHEN slot<=160 THEN $6 ELSE '0' END,slot
        FROM generate_series($2::integer,$3::integer) n CROSS JOIN generate_series(1,180) slot
        WHERE n<>$5 OR slot<180 ORDER BY n,slot`, [...args, qualifyingScore, highScore]);
    });
    if (last % 200 === 0 || last === count) console.log(JSON.stringify({ event: 'seed-progress', occurrenceId: id, buckets: last }));
  }
  assert.ok((await occurrence(id)).ends_at > ctx.clock.now(), 'Event expired while seeding');
  return { occurrenceId: id, buckets: count, players: count * 180 - (leavePlayerSeat ? 1 : 0), qualifyingScore };
}

async function audit(id: string) {
  const row = await occurrence(id);
  assert.equal(row.state, 'finalized', 'Wait for all buckets to finalize before auditing');
  const balance = await ctx.content.load('balance', row.balance_id, row.balance_version);
  const threshold = canonicalThreshold((balance.json as { settings: { milestoneThresholds: string[] } }).settings.milestoneThresholds[0]);
  const pack = readRewardPack((await ctx.content.load('reward-pack', row.reward_pack_id, row.reward_pack_version)).json);
  const { rows: [summary] } = await ctx.db.query(`SELECT count(*)::int AS buckets,
    count(*) FILTER (WHERE finalized_at IS NULL)::int AS unfinished,
    coalesce(sum(finalize_attempts),0)::int AS failed_attempts,
    min(finalized_at) AS first_bucket_at,max(finalized_at) AS last_bucket_at
    FROM buckets WHERE occurrence_id=$1`, [id]);
  assert.equal(summary.unfinished, 0);
  let players = 0, qualified = 0, ineligible = 0;
  for (let first = 1; first <= summary.buckets; first += 20) {
    // Independent SQL ordering checks the finalizer's JS sort, including exact large scores and ties.
    const { rows } = await ctx.db.query(`WITH ranked AS (
      SELECT m.*,row_number() OVER (PARTITION BY m.bucket_id ORDER BY length(m.score) DESC,
        m.score COLLATE "C" DESC,m.score_revision) AS expected_place
      FROM bucket_members m JOIN buckets b ON b.id=m.bucket_id
      WHERE b.occurrence_id=$1 AND b.bucket_no BETWEEN $2 AND $3)
      SELECT m.*,a.id AS award_id,a.place AS award_place,a.items,a.reward_pack,a.expires_at
      FROM ranked m LEFT JOIN awards a ON a.occurrence_id=m.occurrence_id AND a.player_id=m.player_id AND a.kind='rank'`,
      [id, first, first + 19]);
    for (const member of rows) {
      players++;
      const place = Number(member.expected_place);
      assert.equal(member.final_place, place, 'Wrong rank: ' + member.player_id);
      if (compareCanonical(member.score, threshold) < 0) {
        ineligible++;
        assert.equal(member.award_id, null, 'Ineligible player rewarded: ' + member.player_id);
        continue;
      }
      qualified++;
      const rewardPlace = Math.min(place, pack.ranks.at(-1)!.to);
      const tier = pack.ranks.find(r => r.from <= rewardPlace && rewardPlace <= r.to)!;
      assert.equal(member.award_id, id + '.' + member.player_id + '.rank');
      assert.equal(member.award_place, place);
      assert.deepEqual(member.items, tier.items, 'Wrong prize: ' + member.player_id);
      assert.equal(member.reward_pack, row.reward_pack_id + '@' + row.reward_pack_version);
      assert.equal(+member.expires_at, +row.ends_at + config.awardRetentionDays * 86400000);
    }
  }
  const { rows: [counts] } = await ctx.db.query(`SELECT
    (SELECT count(*)::int FROM bucket_members WHERE occurrence_id=$1) AS members,
    (SELECT count(*)::int FROM awards WHERE occurrence_id=$1 AND kind='rank') AS awards`, [id]);
  assert.equal(players, counts.members, 'Duplicate or missing members in audit');
  assert.equal(qualified, counts.awards, 'Duplicate, missing, or orphan rank awards');
  const result = { occurrenceId: id, auditedAt: ctx.clock.now().toISOString(), ...summary,
    players, qualified, ineligible, rankAwards: counts.awards,
    endsAt: row.ends_at.toISOString(), finalizedAt: row.finalized_at.toISOString(),
    completionAfterEndSeconds: (+row.finalized_at - +row.ends_at) / 1000 };
  await mkdir(stateDir, { recursive: true });
  await writeFile(new URL('reward-audit-' + id + '.json', stateDir), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
}

try {
  if (action === 'prepare') {
    const start = ctx.clock.now().getTime() + 2000;
    const id = await createDraft(ctx, { skin: currentMonsterPin, balance: 'tpb-b2@2', rewardPack: 'main-managers-a@1',
      startsAt: new Date(start).toISOString(), endsAt: new Date(start + 3600000).toISOString(),
      note: 'Local many-bucket reward validation' }, 'local-reward-audit');
    await mutateOccurrence(ctx, id, 'schedule', { revision: '1' }, 'local-reward-audit');
    const seeded = await populate(id, Number(argument ?? 1000), false);
    await delay(Math.max(0, start - ctx.clock.now().getTime()));
    const row = await occurrence(id);
    await mutateOccurrence(ctx, id, 'stop', { revision: String(row.revision), confirm: id }, 'local-reward-audit');
    console.log(JSON.stringify({ ...seeded, event: 'ended-for-audit' }));
  } else if (action === 'populate') {
    console.log(JSON.stringify(await populate(argument, Number(countArgument ?? 1000), true)));
  } else {
    if (action === 'watch') {
      const deadline = Date.now() + 30 * 60000;
      while ((await occurrence(argument)).state !== 'finalized') {
        assert.ok(Date.now() < deadline, 'Event did not finalize within 30 minutes');
        await delay(1000);
      }
    }
    await audit(argument);
  }
} finally { await ctx.close(); }
