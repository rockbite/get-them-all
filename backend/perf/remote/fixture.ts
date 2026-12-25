import { createHash, createHmac, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { BigNumber } from '../../../src/game-data/BigNumber';
import { currentMonsterSkin } from '../../../src/lte/content/currentMonsterSkin';
import { canonicalThreshold } from '../../../src/lte/content/canonicalThreshold';
import type { Options } from './guard';

export interface Fixture {
  runId: string; secret: string; players: number; occurrenceId: string; threshold: string; assetPath: string;
}
export const playerId = (f: Fixture, n: number) => 'p-' + f.runId + n.toString(36);
export const playerSecret = (f: Fixture, n: number) => createHmac('sha256', f.secret).update(playerId(f, n)).digest('base64url');

export async function seed(db: Pick<Pool, 'query'>, opts: Options, prejoinedPlayers = opts.players): Promise<Fixture> {
  const runId = 'perf' + randomBytes(6).toString('hex');
  const { rows: [balance] } = await db.query("SELECT body FROM content_versions WHERE kind='balance' AND id='tpb-b2' AND version=2");
  if (!balance) throw Error('Published tpb-b2@2 content is required');
  const threshold = canonicalThreshold(JSON.parse(balance.body.toString()).settings.milestoneThresholds[0]);
  const asset = (await db.query(`SELECT file FROM content_assets WHERE skin_id=$1 AND skin_version=$2 ORDER BY bytes DESC LIMIT 1`,
    [currentMonsterSkin.id, currentMonsterSkin.version])).rows[0];
  if (!asset) throw Error('Published skin assets required for real object-storage tests');
  const f: Fixture = { runId, secret: randomBytes(32).toString('hex'), players: opts.players, occurrenceId: '', threshold,
    assetPath: `/v1/content/skin/${currentMonsterSkin.id}/${currentMonsterSkin.version}/assets/${encodeURIComponent(asset.file)}` };
  // Fixture construction is outside measured phases. No application schema or limiter changes.
  for (let start = 0; start < f.players; start += 1000) {
    const rows = Array.from({ length: Math.min(1000, f.players - start) }, (_, i) => {
      const n = start + i;
      return { id: playerId(f, n), hash: createHash('sha256').update(Buffer.from(playerSecret(f, n), 'base64url')).digest('hex') };
    });
    await db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile,campaign_score)
      SELECT id,gen_random_uuid(),decode(hash,'hex'),'web','0.1.16',clock_timestamp(),
      '{"name":"Perf Player","avatar":"pilot","introduced":true}'::jsonb,30000
      FROM jsonb_to_recordset($1::jsonb) x(id text,hash text)`, [JSON.stringify(rows)]);
  }
  const { rows: [event] } = await db.query(`INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,
    reward_pack_id,reward_pack_version,note,created_at,updated_at)
    VALUES('occ-'||lpad(nextval('occurrence_seq')::text,8,'0'),'active',clock_timestamp(),clock_timestamp()+interval '1 day',
      $1,$2,'tpb-b2',2,'gems-and-boxes-a',1,$3,clock_timestamp(),clock_timestamp()) RETURNING id`,
    [currentMonsterSkin.id, currentMonsterSkin.version, 'Performance fixture ' + runId]);
  f.occurrenceId = event.id;
  if (opts.scenario !== 'joins') {
    const count = opts.scenario === 'hot-bucket' ? 200 : prejoinedPlayers;
    const initialScore = opts.scenario === 'finalization' ? new BigNumber(threshold).toIntegerString() : '0';
    await db.query(`INSERT INTO buckets(id,occurrence_id,bucket_no,capacity,member_count,revision,created_at)
      SELECT $1||'/b-'||lpad(n::text,8,'0'),$1,n,200,least(200,$2-(n-1)*200),least(200,$2-(n-1)*200),clock_timestamp()
      FROM generate_series(1,ceil($2::numeric/200)::int) n`, [f.occurrenceId, count]);
    const ids = Array.from({ length: count }, (_, n) => playerId(f, n));
    await db.query(`INSERT INTO bucket_members(occurrence_id,player_id,bucket_id,slot_no,display_name,avatar_seed,joined_at,score_revision,score)
      SELECT $1,id,$1||'/b-'||lpad(((n-1)/200+1)::text,8,'0'),(n-1)%200+1,'Perf Player',0,clock_timestamp(),(n-1)%200+1,$3
      FROM unnest($2::text[]) WITH ORDINALITY p(id,n)`, [f.occurrenceId, ids, initialScore]);
  }
  await db.query('ANALYZE players'); await db.query('ANALYZE bucket_members');
  return f;
}

export async function finishEvent(db: Pool, f: Fixture, finalize: boolean) {
  // The real API scheduler handles finalization; the runner never calls the finalizer itself.
  await db.query(`UPDATE occurrences SET ends_at=greatest(starts_at+interval '1 millisecond',clock_timestamp()),
    state=$2,updated_at=clock_timestamp() WHERE id=$1 AND note=$3 AND state='active'`,
    [f.occurrenceId, finalize ? 'active' : 'cancelled', 'Performance fixture ' + f.runId]);
}

export async function integrity(db: Pool, f: Fixture, finalized = false) {
  const counts = (await db.query(`SELECT count(*)::int AS buckets,coalesce(sum(member_count),0)::int AS members,
    count(*) FILTER(WHERE member_count<>(SELECT count(*) FROM bucket_members m WHERE m.bucket_id=b.id))::int AS inconsistent
    FROM buckets b WHERE occurrence_id=$1`, [f.occurrenceId])).rows[0];
  const event = (await db.query('SELECT state,finalize_error,finalized_at FROM occurrences WHERE id=$1', [f.occurrenceId])).rows[0];
  const awards = (await db.query(`SELECT kind,state,count(*)::int AS count FROM awards WHERE occurrence_id=$1 GROUP BY 1,2`, [f.occurrenceId])).rows;
  const places = (await db.query(`SELECT count(*) FILTER(WHERE final_place IS NULL)::int AS missing,
    count(*) FILTER(WHERE final_place IS DISTINCT FROM expected)::int AS incorrect FROM
    (SELECT final_place,row_number() OVER(PARTITION BY bucket_id ORDER BY length(score) DESC,score COLLATE "C" DESC,score_revision,player_id) AS expected
     FROM bucket_members WHERE occurrence_id=$1) p`, [f.occurrenceId])).rows[0];
  const claims = (await db.query(`SELECT count(*)::int AS count FROM award_claim_receipts WHERE player_id LIKE $1`, ['p-' + f.runId + '%'])).rows[0].count;
  const rankAwards = awards.filter(a => a.kind === 'rank').reduce((n, a) => n + a.count, 0);
  return { passed: counts.inconsistent === 0 && !event.finalize_error && (!finalized ||
    (event.state === 'finalized' && places.missing === 0 && places.incorrect === 0 && rankAwards === counts.members)),
    ...counts, event, places, awards, claims };
}
