import { randomUUID } from 'node:crypto';
import type { ServiceContext } from '../module';
import { transaction } from '../platform/db';
import { campaignRankLimit } from '../../../src/shared/campaignLeaderboard';

export const ranked = 'campaign_rank_eligible(campaign_score, public_profile) AND NOT blocked AND deleted_at IS NULL';
export interface Position { id: string; level: number; stationRanks: number }
interface Ranking { nearby: (Position & { place: number })[]; leaders: Position[]; self?: Position & { place: number } }
const batchSize = 512;

export function campaignPosition(id: string, score: number): Position {
  return { id, level: Math.floor(score / 10000), stationRanks: score % 10000 };
}

// A negative score on the empty member identifies the last committed index generation.
const readRanks = `
if redis.call('ZSCORE',KEYS[1],'') ~= ARGV[3] then return nil end
local top = redis.call('ZREVRANGE',KEYS[1],0,ARGV[2]-1,'WITHSCORES')
local place = redis.call('ZREVRANK',KEYS[1],ARGV[1])
local nearby = {}
if place and place >= tonumber(ARGV[2]) then
  nearby = redis.call('ZREVRANGE',KEYS[1],math.max(tonumber(ARGV[2]),place-5),place+5,'WITHSCORES')
end
return {top,place or -1,redis.call('ZSCORE',KEYS[1],ARGV[1]) or 0,nearby}`;
const applyChanges = `
if redis.call('ZSCORE',KEYS[1],'') ~= ARGV[1] then return 0 end
for i=3,#ARGV,2 do
  if ARGV[i+1]=='' then redis.call('ZREM',KEYS[1],ARGV[i])
  else redis.call('ZADD',KEYS[1],ARGV[i+1],ARGV[i]) end
end
redis.call('ZADD',KEYS[1],ARGV[2],'')
return 1`;

async function synchronize(ctx: ServiceContext, key: string) {
  return transaction(ctx.db, async tx => {
    const lock = await tx.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS held', [key]);
    if (!lock.rows[0].held) return undefined; // Another worker is building. Serve this read from SQL.
    const state = await tx.query('SELECT version FROM campaign_rank_index');
    const version = Number(state.rows[0].version);
    if (await ctx.redis.zscore(key, '') !== String(-version)) {
      const staging = key + ':' + randomUUID();
      // A cursor sees one database snapshot. Only a finished set becomes visible.
      await tx.query(`DECLARE campaign_rows NO SCROLL CURSOR FOR SELECT id,campaign_score FROM players WHERE ${ranked}`);
      await ctx.redis.multi().zadd(staging, -version, '').expire(staging, 300).exec();
      for (;;) {
        const { rows } = await tx.query('FETCH FORWARD 512 FROM campaign_rows');
        if (!rows.length) break;
        await ctx.redis.zadd(staging, ...rows.flatMap(r => [r.campaign_score, r.id]));
        await ctx.redis.expire(staging, 300);
      }
      await ctx.redis.eval("if not redis.call('ZSCORE',KEYS[1],'') then return redis.error_reply('incomplete') end; redis.call('RENAME',KEYS[1],KEYS[2]); return redis.call('PERSIST',KEYS[2])", 2, staging, key);
    }
    const changes = await tx.query('SELECT player_id FROM campaign_rank_changes ORDER BY player_id LIMIT $1 FOR UPDATE', [batchSize]);
    if (!changes.rowCount) return version;
    const ids = changes.rows.map(r => r.player_id as string);
    // Read after taking the queue locks. A later committed change will enqueue the player again.
    const { rows } = await tx.query(`SELECT id,campaign_score FROM players WHERE id=ANY($1) AND ${ranked}`, [ids]);
    const scores = new Map(rows.map(r => [r.id, r.campaign_score]));
    const next = version + 1;
    if (!await ctx.redis.eval(applyChanges, 1, key, -version, -next, ...ids.flatMap(id => [id, scores.get(id) ?? '']))) return undefined;
    await tx.query('UPDATE campaign_rank_index SET version=$1', [next]);
    await tx.query('DELETE FROM campaign_rank_changes WHERE player_id=ANY($1)', [ids]);
    return ids.length < batchSize ? next : undefined;
  }, 'global_index');
}

export async function readCampaignRanks(ctx: ServiceContext, id: string): Promise<Ranking> {
  const key = ctx.config.redisPrefix + 'campaign:order:v2';
  try {
    const state = await ctx.db.query('SELECT version, EXISTS(SELECT 1 FROM campaign_rank_changes) AS dirty FROM campaign_rank_index');
    const read = (version: number) => ctx.redis.eval(readRanks, 1, key, id, campaignRankLimit, -version) as Promise<[string[], number, string, string[]] | null>;
    let result = state.rows[0].dirty ? null : await read(Number(state.rows[0].version));
    if (!result) {
      const version = await synchronize(ctx, key);
      if (version !== undefined) result = await read(version);
    }
    if (result) {
      const [pairs, rank, score, neighbors] = result, leaders: Position[] = [];
      for (let i = 0; i < pairs.length; i += 2) {
        if (pairs[i]) leaders.push(campaignPosition(pairs[i], Number(pairs[i + 1])));
      }
      const nearby: Ranking['nearby'] = [];
      for (let i = 0; i < neighbors.length; i += 2) {
        if (neighbors[i]) nearby.push({ ...campaignPosition(neighbors[i], Number(neighbors[i + 1])), place: Math.max(campaignRankLimit, rank - 5) + i / 2 + 1 });
      }
      return { leaders, nearby, self: rank < 0 ? undefined : { ...campaignPosition(id, Number(score)), place: rank + 1 } };
    }
  } catch (err) { ctx.log.warn({ err }, 'Campaign rank index unavailable'); }

  const result = await ctx.db.query(`
    WITH own AS (SELECT 1+(SELECT count(*) FROM players WHERE ${ranked} AND
      (campaign_score,id COLLATE "C")>(p.campaign_score,p.id)) AS place FROM players p WHERE id=$1 AND ${ranked})
    SELECT ARRAY(SELECT json_build_object('id',n.id,'level',n.campaign_score/10000,'stationRanks',n.campaign_score%10000,
      'place',n.place) FROM own CROSS JOIN LATERAL (
        SELECT id,campaign_score,row_number() OVER (ORDER BY campaign_score DESC,id COLLATE "C" DESC) AS place
        FROM players WHERE ${ranked} AND own.place>$2 ORDER BY campaign_score DESC,id COLLATE "C" DESC
        OFFSET greatest($2,own.place-6) LIMIT greatest(0,own.place+5-greatest($2,own.place-6))
      ) n ORDER BY n.place) AS nearby,
      ARRAY(SELECT json_build_object('id',id,'level',campaign_score / 10000,'stationRanks',campaign_score % 10000) FROM players
      WHERE ${ranked} ORDER BY campaign_score DESC,id COLLATE "C" DESC LIMIT $2) AS leaders,
      (SELECT json_build_object('id',p.id,'level',p.campaign_score / 10000,'stationRanks',p.campaign_score % 10000,'place',
        1+(SELECT count(*) FROM players WHERE ${ranked} AND (campaign_score,id COLLATE "C")>(p.campaign_score,p.id)))
       FROM players p WHERE id=$1 AND ${ranked}) AS self`, [id, campaignRankLimit]);
  return result.rows[0];
}
