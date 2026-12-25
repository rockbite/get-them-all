import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { campaignRankLimit } from '../../../src/shared/campaignLeaderboard';
import type { ServiceContext } from '../module';
import { campaignPosition, type Position as CampaignPosition } from './campaignRankIndex';
import { transaction } from '../platform/db';

export type WeeklyTab = 'location' | 'join';
interface Group { week: string; tab: WeeklyTab; cohort: string }
interface Position extends CampaignPosition { place: number }
const batch = 512;
const ttl = 8 * 86400; // Previous-week indexes expire even if no one opens the group again.

const valid = `
local function valid(order, members, version)
  return redis.call('HGET',members,'') == version and redis.call('ZSCORE',order,'!'..version)
     and redis.call('ZCARD',order) == redis.call('HLEN',members)
end
`;
const read = valid + `
if not valid(KEYS[1],KEYS[2],ARGV[1]) then return nil end
local own = redis.call('HGET',KEYS[2],ARGV[2])
if not own then return nil end
local rank = redis.call('ZREVRANK',KEYS[1],own)
if not rank then return nil end
return {redis.call('ZREVRANGE',KEYS[1],0,tonumber(ARGV[3])-1),rank,own}`;
const patch = valid + `
if not valid(KEYS[1],KEYS[2],ARGV[1]) then return 0 end
for i=4,#ARGV,2 do
  local old = redis.call('HGET',KEYS[2],ARGV[i])
  if old then redis.call('ZREM',KEYS[1],old) end
  if ARGV[i+1] == '' then
    redis.call('HDEL',KEYS[2],ARGV[i])
  else
    redis.call('ZADD',KEYS[1],0,ARGV[i+1])
    redis.call('HSET',KEYS[2],ARGV[i],ARGV[i+1])
  end
end
redis.call('ZREM',KEYS[1],'!'..ARGV[1])
redis.call('ZADD',KEYS[1],0,'!'..ARGV[2])
redis.call('HSET',KEYS[2],'',ARGV[2])
redis.call('EXPIRE',KEYS[1],ARGV[3])
redis.call('EXPIRE',KEYS[2],ARGV[3])
return 1`;
const publish = valid + `
if not valid(KEYS[3],KEYS[4],ARGV[1]) or redis.call('ZCARD',KEYS[3]) ~= tonumber(ARGV[2])+1 then return 0 end
redis.call('RENAME',KEYS[3],KEYS[1])
redis.call('RENAME',KEYS[4],KEYS[2])
redis.call('EXPIRE',KEYS[1],ARGV[3])
redis.call('EXPIRE',KEYS[2],ARGV[3])
return 1`;

const memberQuery = `SELECT id, lpad(campaign_score::text,19,'0') || id AS member
  FROM campaign_league_groups WHERE week=$1 AND tab=$2 AND cohort=$3`;

function keys(ctx: ServiceContext, group: Group): [string,string] {
  const key = ctx.config.redisPrefix + 'campaign:weekly:progress:' + group.week + ':' + group.tab + ':' + group.cohort;
  return [key,key + ':members'];
}
function params(group: Group) { return [group.week,group.tab,group.cohort]; }

function position(member: string, place: number): Position {
  // A fixed-width score followed by the ID sorts exactly like the Global board.
  return { ...campaignPosition(member.slice(19), Number(member.slice(0,19))), place };
}
async function cached(ctx: ServiceContext, group: Group, player: string, version: string) {
  const value = await ctx.redis.eval(read,2,...keys(ctx,group),version,player,campaignRankLimit) as [string[],number,string] | null;
  if (!value) return;
  const rows = value[0].filter(member => !member.startsWith('!')).map((m,i) => position(m,i+1));
  if (value[1] >= campaignRankLimit) rows.push(position(value[2],value[1]+1));
  return rows;
}

async function rebuild(ctx: ServiceContext, tx: PoolClient, group: Group, version: string) {
  const [order,members] = keys(ctx,group);
  const tempOrder = order + ':build:' + version, tempMembers = members + ':build:' + version;
  await ctx.redis.multi().zadd(tempOrder,0,'!'+version).hset(tempMembers,'',version)
    .expire(tempOrder,300).expire(tempMembers,300).exec();
  await tx.query('DECLARE league_rows NO SCROLL CURSOR FOR ' + memberQuery,params(group));
  let count = 0;
  for (;;) {
    const { rows } = await tx.query<{id:string; member:string}>('FETCH FORWARD 512 FROM league_rows');
    if (!rows.length) break;
    count += rows.length;
    await ctx.redis.multi().zadd(tempOrder,...rows.flatMap(r => [0,r.member]))
      .hset(tempMembers,...rows.flatMap(r => [r.id,r.member]))
      .expire(tempOrder,300).expire(tempMembers,300).exec();
  }
  await tx.query('CLOSE league_rows');
  if (!await ctx.redis.eval(publish,4,order,members,tempOrder,tempMembers,version,count,ttl))
    throw Error('Incomplete weekly rank index rebuild');
}

async function state(tx: PoolClient, group: Group) {
  const { rows: [row] } = await tx.query<{version: string | null; dirty: boolean}>(`
    SELECT (SELECT version FROM campaign_weekly_rank_indexes WHERE week=$1 AND tab=$2 AND cohort=$3) AS version,
      EXISTS(SELECT 1 FROM campaign_weekly_rank_outbox WHERE week=$1 AND tab=$2 AND cohort=$3) AS dirty`,params(group));
  return row;
}

// Caller holds a repeatable-read SQL snapshot. Only index consumers share this lock;
// the progress transaction just appends messages. A crash after Redis publication
// leaves a different UUID from PostgreSQL, forcing a rebuild on the next consumer.
async function synchronize(ctx: ServiceContext, tx: PoolClient, group: Group, oldVersion: string | null) {
  const [order,members] = keys(ctx,group);
  const lock = await tx.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS held',[order]);
  if (!lock.rows[0].held) return null;
  const { rows: messages } = await tx.query<{message:string; player_id:string}>(`
    SELECT message,player_id FROM campaign_weekly_rank_outbox
    WHERE week=$1 AND tab=$2 AND cohort=$3 ORDER BY message LIMIT $4`,[...params(group),batch+1]);
  const chunk = messages.slice(0,batch);
  const ids = [...new Set(chunk.map(r=>r.player_id))];
  const version = randomUUID();
  let patched = false;
  if (oldVersion && ids.length) {
    const { rows } = await tx.query<{id:string; member:string}>(memberQuery+' AND id=ANY($4)',[...params(group),ids]);
    const current = new Map(rows.map(r=>[r.id,r.member]));
    patched = !!await ctx.redis.eval(patch,2,order,members,oldVersion,version,ttl,...ids.flatMap(id=>[id,current.get(id) ?? '']));
  }
  if (!patched) await rebuild(ctx,tx,group,version);
  await tx.query(`INSERT INTO campaign_weekly_rank_indexes(week,tab,cohort,version) VALUES($1,$2,$3,$4)
    ON CONFLICT(week,tab,cohort) DO UPDATE SET version=excluded.version`,[...params(group),version]);
  if (patched) {
    await tx.query('DELETE FROM campaign_weekly_rank_outbox WHERE message=ANY($1::bigint[])',
      [chunk.map(row => row.message)]);
  } else {
    // This repeatable-read rebuild contains every message visible in its snapshot.
    // Acknowledge those exact rows. Concurrent writers append separate immutable messages.
    await tx.query('DELETE FROM campaign_weekly_rank_outbox WHERE week=$1 AND tab=$2 AND cohort=$3', params(group));
  }
  // A partial patch may still lack a player update; use SQL until the queue catches up.
  return !patched || messages.length <= batch ? version : undefined;
}

async function sqlRanks(tx: PoolClient, group: Group, player: string): Promise<Position[]> {
  const { rows } = await tx.query(`SELECT id,place::int,campaign_score FROM (
    SELECT id,campaign_score,row_number() OVER (ORDER BY campaign_score DESC,id COLLATE "C" DESC) AS place
    FROM campaign_league_groups WHERE week=$1 AND tab=$2 AND cohort=$3
  ) ranks WHERE place <= $4 OR id=$5 ORDER BY place`,[...params(group),campaignRankLimit,player]);
  return rows.map(row => ({ ...campaignPosition(row.id, Number(row.campaign_score)), place: row.place }));
}

export async function weeklyPositions(ctx: ServiceContext, tx: PoolClient, group: Group,
  player: string, useIndex: boolean): Promise<Position[]> {
  if (useIndex) {
    const index = await state(tx,group);
    if (index.version && !index.dirty) {
      const rows = await cached(ctx,group,player,index.version);
      if (rows) return rows;
    }
    const version = await synchronize(ctx,tx,group,index.version);
    if (version) {
      const rows = await cached(ctx,group,player,version);
      if (rows) return rows;
    }
  }
  return sqlRanks(tx,group,player);
}

export async function maintainWeeklyRankIndexes(ctx: ServiceContext) {
  const {rows:[period]} = await ctx.db.query(`SELECT campaign_league_week(day)::text AS week
    FROM campaign_league_calendar WHERE day >= campaign_league_week(campaign_league_day())`);
  if (!period) return;
  const {week} = period;
  // Old-week indexes have no live readers. Retire their messages and generation records in bounded batches.
  for (const table of ['campaign_weekly_rank_outbox','campaign_weekly_rank_indexes'])
    await ctx.db.query(`DELETE FROM ${table} WHERE ctid IN (SELECT ctid FROM ${table} WHERE week<$1 LIMIT $2)`,[week,batch]);
  const started = performance.now();
  do {
    const processed = await transaction(ctx.db, async tx => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const { rows: [group] } = await tx.query<Group>(`SELECT week::text,tab,cohort
        FROM campaign_weekly_rank_outbox WHERE week=$1 AND week=campaign_league_week(campaign_league_day()) ORDER BY message LIMIT 1`, [week]);
      if (!group) return false;
      return await synchronize(ctx, tx, group, (await state(tx, group)).version) !== null;
    }, 'weekly_index');
    if (!processed) break;
  } while (performance.now() - started < 250);
}
