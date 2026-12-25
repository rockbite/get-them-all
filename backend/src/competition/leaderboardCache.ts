import { SCORE_MAX_DIGITS } from '../../../src/lte/contract/competition.js';
import type { Queryable, ServiceContext } from '../module.js';
import { ApiError } from '../platform/errors.js';
import { buildSnapshot, ownPlace, type Member, type Snapshot } from './snapshot.js';

type Metadata = Omit<Snapshot, 'entries'>;
export interface MemberUpdate extends Metadata { member: Member }
interface View extends Metadata {
  place: number;
  member: Member;
  bucketSize: number;
  visible: { m: Member; place: number }[];
}

// Equal numeric scores make Redis order members lexicographically. Complemented,
// padded digits put the largest exact integer first; the earliest revision wins ties.
export function orderKey(member: Member) {
  const score = member.score.padStart(SCORE_MAX_DIGITS, '0').replace(/\d/g, d => String(9 - Number(d)));
  return (member.finalPlace === null
    ? score + ':' + String(member.scoreRevision).padStart(20, '0')
    : String(member.finalPlace).padStart(10, '0')) + ':' + member.playerId;
}
export function leaderboardKeys(ctx: ServiceContext, bucketId: string) {
  const base = ctx.config.redisPrefix + 'lb:v3:{' + bucketId + '}:';
  return [base + 'meta', base + 'order', base + 'members'];
}
const complete = `
local raw = redis.call('GET', KEYS[1])
local meta = raw and cjson.decode(raw)
local count = redis.call('ZCARD', KEYS[2])
local complete = meta and count == meta.count and redis.call('HLEN', KEYS[3]) == count
`;
const replace = complete + `
local incoming = cjson.decode(ARGV[1])
if complete and meta.revision >= incoming.revision then return 0 end
-- A partial eviction must not allow an older snapshot to replace newer metadata.
if meta and meta.revision > incoming.revision then return 0 end
redis.call('DEL', KEYS[2], KEYS[3])
for i=3,#ARGV,3 do
  redis.call('ZADD', KEYS[2], 0, ARGV[i])
  redis.call('HSET', KEYS[3], ARGV[i+1], ARGV[i+2])
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
redis.call('EXPIRE', KEYS[2], ARGV[2])
redis.call('EXPIRE', KEYS[3], ARGV[2])
return 1`;
const update = complete + `
local incoming = cjson.decode(ARGV[1])
if not complete then return 0 end
-- Membership, legacy score writes and finalization change the base revision.
-- Those require a full snapshot, never a single-member patch.
if meta.final or incoming.final or meta.baseRevision ~= incoming.baseRevision then return 0 end
local rawOld = redis.call('HGET', KEYS[3], ARGV[3])
if not rawOld then return 0 end
local old = cjson.decode(rawOld)
local member = cjson.decode(ARGV[5]).member
local delta = member.scoreUpdates - old.member.scoreUpdates
if delta <= 0 then return 1 end
redis.call('ZREM', KEYS[2], old.order)
redis.call('ZADD', KEYS[2], 0, ARGV[4])
redis.call('HSET', KEYS[3], ARGV[3], ARGV[5])
-- Only credit the changes actually applied. incoming.revision can include a
-- different player's commit whose cache write has not arrived yet.
meta.revision = meta.revision + delta
redis.call('SET', KEYS[1], cjson.encode(meta), 'EX', ARGV[2])
redis.call('EXPIRE', KEYS[2], ARGV[2])
redis.call('EXPIRE', KEYS[3], ARGV[2])
return 1`;
const read = complete + `
if not complete or meta.revision < tonumber(ARGV[2]) then return nil end
local self = redis.call('HGET', KEYS[3], ARGV[1])
if not self then return nil end
self = cjson.decode(self)
local rank = redis.call('ZRANK', KEYS[2], self.order)
if not rank then return nil end
local place = rank + 1
if meta.final then place = self.member.finalPlace end
local orders = {}
local top, around = tonumber(ARGV[3]), tonumber(ARGV[4])
if top > 0 then orders = redis.call('ZRANGE', KEYS[2], 0, top - 1) end
local nearby
if meta.final then
  nearby = redis.call('ZRANGEBYLEX', KEYS[2], '[' .. string.format('%010d:', math.max(1, place-around)),
    '[' .. string.format('%010d:', place+around) .. '~')
else
  nearby = redis.call('ZRANGE', KEYS[2], math.max(0,rank-around), rank+around)
end
for _,order in ipairs(nearby) do table.insert(orders,order) end
local seen, visible = {}, {}
for _,order in ipairs(orders) do
  if not seen[order] then
    seen[order] = true
    -- Anchor the scan so long score prefixes are not retried at every character.
    local id = string.match(order, '^.*:([^:]+)$')
    local record = redis.call('HGET', KEYS[3], id)
    if not record then return nil end
    local member = cjson.decode(record).member
    local p = redis.call('ZRANK', KEYS[2], order) + 1
    if meta.final then p = member.finalPlace end
    table.insert(visible, {m=member, place=p})
  end
end
table.sort(visible, function(a,b) return a.place < b.place end)
meta.place, meta.member, meta.bucketSize, meta.visible = place, self.member, count, visible
return cjson.encode(meta)`;

export async function cacheSnapshot(ctx: ServiceContext, snap: Snapshot) {
  const { entries, ...metadata } = snap;
  try {
    await ctx.redis.eval(replace, 3, ...leaderboardKeys(ctx, snap.bucketId),
      JSON.stringify({ ...metadata, count: entries.length }), snap.final ? 3600 : 60,
      ...entries.flatMap(member => [orderKey(member), member.playerId, JSON.stringify({ order: orderKey(member), member })]));
  } catch (err) { ctx.metrics?.cacheEvent('write_error'); ctx.log.warn({ err }, 'Could not cache standings'); }
}
export async function cacheMember(ctx: ServiceContext, value: MemberUpdate) {
  const { member, ...metadata } = value;
  try {
    await ctx.redis.eval(update, 3, ...leaderboardKeys(ctx, value.bucketId),
      JSON.stringify(metadata), 60, member.playerId, orderKey(member), JSON.stringify({ order: orderKey(member), member }));
  } catch (err) { ctx.metrics?.cacheEvent('write_error'); ctx.log.warn({ err }, 'Could not cache score'); }
  // A missing/gapped cache is rebuilt by the following read, after the DB commit.
}
// Share only in-flight work within this API context, not a second long-lived cache.
// Other API instances may rebuild independently; Redis still fences stale writes.
const rebuilds = new WeakMap<ServiceContext, Map<string, Promise<Snapshot>>>();
async function rebuildSnapshot(ctx: ServiceContext, bucketId: string, revision: number) {
  let pending = rebuilds.get(ctx);
  if (!pending) { pending = new Map(); rebuilds.set(ctx, pending); }
  for (;;) {
    const existing = pending.get(bucketId);
    if (!existing) break;
    const snap = await existing;
    if (snap.revision >= revision) return snap;
    // This reader observed a commit after the shared SELECT began. Join a newer
    // rebuild, or start one after the old promise has removed itself.
  }
  ctx.metrics?.cacheEvent('rebuild');
  const work = buildSnapshot(ctx.db, bucketId).then(async snap => {
    await cacheSnapshot(ctx, snap);
    return snap;
  }).finally(() => { pending.delete(bucketId); });
  pending.set(bucketId, work);
  const snap = await work;
  if (snap.revision < revision) throw new ApiError(503, 'unavailable', 'Please retry standings');
  return snap;
}
export async function readLeaderboard(ctx: ServiceContext, bucketId: string, playerId: string,
  revision: number, top = 0, around = 0): Promise<View> {
  let cached: View | undefined;
  try {
    const json = await ctx.redis.eval(read, 3, ...leaderboardKeys(ctx, bucketId), playerId, revision, top, around);
    if (typeof json === 'string') cached = JSON.parse(json) as View;
  } catch (err) { ctx.metrics?.cacheEvent('read_error'); ctx.log.warn({ err }, 'Standings cache unavailable'); }
  if (cached) {
    // Check AFTER capturing the Redis view. Per-member patches can temporarily
    // represent a non-prefix subset of commits (A's second update before B's
    // first). Equal counters observed BEFORE Redis would not prove completeness.
    // Every cached change predates this SQL snapshot, so equality here proves
    // that none of its committed changes is missing, including lost Redis writes.
    const { rows: [current] } = await ctx.db.query(
      'SELECT competition_revision(b) AS revision FROM buckets b WHERE id=$1', [bucketId]);
    if (!current) throw new Error('Missing competition bucket ' + bucketId);
    revision = Math.max(revision, Number(current.revision));
    if (cached.revision === revision) {
      ctx.metrics?.cacheEvent('hit');
      return cached;
    }
  }
  ctx.metrics?.cacheEvent('miss');
  const snap = await rebuildSnapshot(ctx, bucketId, revision);
  const { place, member, bucketSize } = ownPlace(snap, playerId);
  const visible = snap.entries.map((m, i) => ({ m, place: m.finalPlace ?? i + 1 }))
    .filter((entry, i) => i < top || Math.abs(entry.place - place) <= around);
  return { bucketId, revision: snap.revision, baseRevision: snap.baseRevision, capacity: snap.capacity, final: snap.final, place, member, bucketSize, visible };
}
export async function readMember(db: Queryable, occurrenceId: string, playerId: string): Promise<MemberUpdate> {
  const { rows: [row] } = await db.query(
    `SELECT b.id,b.revision AS base_revision,competition_revision(b) AS revision,b.capacity,b.finalized_at,m.slot_no,m.score,m.score_revision,m.score_updates,m.score_accepted_at,m.final_place
     FROM bucket_members m JOIN buckets b ON b.id=m.bucket_id WHERE m.occurrence_id=$1 AND m.player_id=$2`,
    [occurrenceId, playerId]);
  if (!row) throw new ApiError(409, 'not_joined', 'Join this event first');
  return { bucketId: row.id, revision: Number(row.revision), baseRevision: Number(row.base_revision), capacity: row.capacity, final: row.finalized_at !== null,
    member: { playerId, slot: row.slot_no, score: row.score, scoreRevision: Number(row.score_revision), scoreUpdates: Number(row.score_updates),
      scoreAcceptedAt: row.score_accepted_at?.toISOString() ?? null, finalPlace: row.final_place } };
}
