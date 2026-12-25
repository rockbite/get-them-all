import { createHarness } from './harness';
import { createContext } from '../src/context';
import { buildApp } from '../src/app';
import type { ServiceContext } from '../src/module';
import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin';

// Advisory locks are database-wide, even when test schemas are isolated.
export const occurrenceId = 'occ-' + process.pid + '001';
export const otherOccurrenceId = 'occ-' + process.pid + '002';
export const bucketId = (n: number, id = occurrenceId) => id + '/b-' + n;
export const endsAt = new Date('2026-12-01T01:00:00Z');

export async function seedFinalization(ctx: ServiceContext, count: number, id = occurrenceId, end = endsAt) {
  const now = ctx.clock.now();
  await ctx.db.query(`INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,
    balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
    VALUES($1,'active',$6,$3,$4,$5,'tpb-b2',1,'gems-and-boxes-a',1,$2,$2)`,
    [id, now, end, currentMonsterSkin.id, currentMonsterSkin.version, new Date(+end - 3600000)]);
  await ctx.db.query(`INSERT INTO buckets(id,occurrence_id,bucket_no,capacity,member_count,revision,created_at)
    SELECT $1||'/b-'||n,$1,n,4,4,4,$3 FROM generate_series(1,$2::integer) n`, [id, count, now]);
  await ctx.db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
    SELECT 'p-'||replace($1,'-','')||'b'||n||'s'||slot,gen_random_uuid(),decode(repeat('01',32),'hex'),'web','0.1.10',$3
    FROM generate_series(1,$2::integer) n CROSS JOIN generate_series(1,4) slot`, [id, count, now]);
  await ctx.db.query(`INSERT INTO bucket_members(occurrence_id,player_id,bucket_id,slot_no,display_name,
    avatar_seed,joined_at,score,score_revision)
    SELECT $1,'p-'||replace($1,'-','')||'b'||n||'s'||slot,$1||'/b-'||n,slot,'Player',0,$3,
      CASE WHEN slot<=2 THEN $4 WHEN slot=3 THEN $5 ELSE '0' END,slot
    FROM generate_series(1,$2::integer) n CROSS JOIN generate_series(1,4) slot ORDER BY n,slot`,
    [id, count, now, '1' + '0'.repeat(72), '9' + '0'.repeat(71)]);
}

export async function finalizationFixture(count: number, peerShared = true) {
  const h = await createHarness(undefined, { sharedBucketFinalization: true });
  const peer = await createContext({ ...h.ctx.config, sharedBucketFinalization: peerShared }, h.clock);
  peer.log.level = 'silent';
  const peerApp = buildApp(peer);
  try {
    await peerApp.ready();
    await seedFinalization(h.ctx, count);
    return { ...h, peer, async close() {
      await peerApp.close();
      await peer.close();
      await h.close();
    } };
  } catch (error) {
    await peerApp.close();
    await peer.close();
    await h.close();
    throw error;
  }
}
