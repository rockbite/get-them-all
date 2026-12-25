import type { FastifyInstance } from 'fastify';
import type { Queryable, ServiceContext } from '../module';
import { transaction } from '../platform/db';
import { ApiError } from '../platform/errors';
import { openWindow } from './joinOccurrence';
import { readLeaderboard } from './leaderboardCache';
import { buildSnapshot, ownPlace } from './snapshot';
import { standingProfiles, standingRow } from './standings';
import { assignRemoteConfig } from '../../../src/lte/contract/remoteConfig';
import type { SwordState } from '../../../src/lte/contract/swordHolder';

async function rules(db: Queryable, player: string) {
  const { rows } = await db.query(
    "SELECT * FROM remote_config WHERE key IN ('sword_holder','sword_holder_sender_ranks')"
  );
  const config = new Map(rows.map((entry) => [entry.key, assignRemoteConfig(entry, player).value]));
  const value = config.get('sword_holder');
  const raw = value && typeof value === 'object' ? value : {};
  const positive = (n: unknown, fallback: number) =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 ? n : fallback;
  return {
    senderRanks: positive(config.get('sword_holder_sender_ranks'), 3),
    range: positive(raw.targetRange, 10),
    seconds: Math.min(31536000, positive(raw.cooldownSeconds, 3600)),
  };
}

async function membership(db: Queryable, id: string, player: string, lock = false) {
  const {
    rows: [member],
  } = await db.query(
    `SELECT b.id, competition_revision(b) AS revision, m.sword_ready_at FROM bucket_members m JOIN buckets b ON b.id=m.bucket_id
     WHERE m.occurrence_id=$1 AND m.player_id=$2` + (lock ? ' FOR UPDATE OF b' : ''),
    [id, player]
  );
  if (!member) throw new ApiError(409, 'not_joined', 'Join this event first');
  return member;
}

export async function swordState(ctx: ServiceContext, id: string, player: string): Promise<SwordState> {
  const occurrence = await ctx.calendar.occurrence(id);
  if (
    !occurrence ||
    occurrence.endsAt <= ctx.clock.now() ||
    !['active', 'scheduled'].includes(occurrence.state)
  )
    throw new ApiError(409, 'occurrence_closed', 'Event closed');
  const m = await membership(ctx.db, id, player);
  const { range, senderRanks } = await rules(ctx.db, player);
  const view = await readLeaderboard(
    ctx,
    m.id,
    player,
    Number(m.revision),
    Math.min(range + senderRanks, 2147483647)
  );
  const eligible =
    view.place > senderRanks
      ? []
      : view.visible.filter((v) => v.place > view.place && v.place - view.place <= range);
  const profiles = eligible.length
    ? await standingProfiles(
        ctx.db,
        eligible.map((v) => v.m.playerId)
      )
    : new Map();
  const inbox = await ctx.db.query(
    'SELECT delivery_id AS id,sender_name AS name,sender_rank AS rank FROM event_poops WHERE occurrence_id=$1 AND recipient=$2 AND NOT cleaned ORDER BY delivery_id',
    [id, player]
  );
  return {
    senderRanks,
    place: view.place,
    readyAt: m.sword_ready_at?.getTime() ?? 0,
    deliveries: inbox.rows,
    targets: eligible
      .filter((v) => profiles.has(v.m.playerId))
      .map((v) => standingRow(v.m, v.place, profiles.get(v.m.playerId)!)),
  };
}

export async function sendPoop(
  ctx: ServiceContext,
  id: string,
  player: string,
  slot: number,
  request: string
) {
  return transaction(ctx.db, async (tx) => {
    const window = await openWindow(ctx, tx, id);
    const bucket = await membership(tx, id, player, true);
    // Score writers and joins take the same bucket lock. Read membership again after waiting for it.
    const now = ctx.clock.now();
    if (now >= window.occurrence.endsAt) throw new ApiError(409, 'occurrence_closed', 'Event closed');
    const replay = await tx.query(
      'SELECT ready_at FROM event_poops WHERE occurrence_id=$1 AND sender=$2 AND request_id=$3',
      [id, player, request]
    );
    if (replay.rowCount) return { readyAt: replay.rows[0].ready_at.getTime() };
    const member = await membership(tx, id, player);
    const board = await buildSnapshot(tx, bucket.id);
    const { place } = ownPlace(board, player);
    const config = await rules(tx, player);
    const targetIndex = board.entries.findIndex((m) => m.slot === slot);
    const target = board.entries[targetIndex];
    if (target && targetIndex + 1 < place)
      throw new ApiError(409, 'target_ahead', 'Recipient now outranks sender');
    if (
      place > config.senderRanks ||
      !target ||
      targetIndex < place ||
      targetIndex >= place + config.range ||
      board.final
    )
      throw new ApiError(409, 'rank_changed', 'Target outside your range');
    if (member.sword_ready_at > now) throw new ApiError(409, 'sword_cooldown', 'Sword is on cooldown');
    const profiles = await standingProfiles(tx, [player, target.playerId]);
    if (profiles.size !== 2) throw new ApiError(409, 'rank_changed', 'Player unavailable');
    const ready = new Date(+now + config.seconds * 1000);
    const {
      rows: [delivery],
    } = await tx.query(
      `INSERT INTO event_poops(request_id,occurrence_id,sender,recipient,sender_name,sender_rank,ready_at)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING delivery_id`,
      [request, id, player, target.playerId, profiles.get(player)!.name, place, ready]
    );
    await tx.query('UPDATE bucket_members SET sword_ready_at=$3 WHERE occurrence_id=$1 AND player_id=$2', [
      id,
      player,
      ready,
    ]);
    await tx.query(
      `INSERT INTO sword_push_jobs(delivery_id,device,due_at)
      SELECT $1, device, $3 FROM sword_push_devices WHERE player_id=$2`,
      [delivery.delivery_id, target.playerId, now]
    );
    return { readyAt: +ready };
  }, 'sword');
}

export function registerSwordHolder(api: FastifyInstance, ctx: ServiceContext) {
  const path = '/occurrences/:occurrenceId/sword';
  type Params = { occurrenceId: string };
  api.get<{ Params: Params }>(path, (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return swordState(ctx, req.params.occurrenceId, req.player.id);
  });
  api.post<{ Params: Params; Body: { slot: number; request: string } }>(
    path,
    {
      schema: {
        body: {
          type: 'object',
          required: ['slot', 'request'],
          properties: { slot: { type: 'integer', minimum: 1 }, request: { type: 'string', format: 'uuid' } },
        },
      },
    },
    (req) => sendPoop(ctx, req.params.occurrenceId, req.player.id, req.body.slot, req.body.request)
  );
  api.delete<{ Params: Params & { drop: string } }>(
    path + '/:drop',
    { schema: { params: { type: 'object', properties: { drop: { type: 'string', format: 'uuid' } } } } },
    async (req) => {
      await ctx.db.query(
        'UPDATE event_poops SET cleaned=true WHERE occurrence_id=$1 AND recipient=$2 AND delivery_id=$3 AND NOT cleaned',
        [req.params.occurrenceId, req.player.id, req.params.drop]
      );
      return { ok: true };
    }
  );
  ctx.calendar.onEnded('sword-holder', async (occurrence) => {
    await ctx.db.query('DELETE FROM event_poops WHERE occurrence_id=$1', [occurrence.id]);
  });
}
