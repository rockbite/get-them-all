import { registerAwardClaims } from './claim';
import type { FastifyInstance } from 'fastify';
import type { AwardsReader, ServiceContext } from '../module';
import { ApiError } from '../platform/errors';
import { fromAwardRow, vestingHooks } from './vesting';
import type { AwardList } from '../../../src/lte/contract/awards';

export function registerAwards(v1: FastifyInstance, context: ServiceContext) {
  registerAwardClaims(v1, context);
  const { db, clock } = context;
  const reader: AwardsReader = {
    async summary(playerId, now) {
      const { rows } = await db.query(
        `SELECT a.id,a.occurrence_id,a.expires_at,o.ends_at <= $2 AS finished
         FROM awards a JOIN occurrences o ON o.id=a.occurrence_id
         WHERE a.player_id=$1 AND a.cancelled_at IS NULL AND a.state='vested' AND a.expires_at>$2
         ORDER BY o.ends_at,o.id,a.stage`, [playerId, now]);
      return { outstanding: rows.length, finished: rows.filter(r => r.finished).map(r => ({
        id: r.id, occurrenceId: r.occurrence_id, expiresAt: r.expires_at.toISOString(),
      })) };
    },
  };
  v1.get('/awards', async request => {
    const { rows } = await db.query(
      `SELECT a.*,o.ends_at,o.skin_id,o.skin_version,s.bytes,s.sha256 FROM awards a JOIN occurrences o ON o.id=a.occurrence_id
       JOIN content_versions s ON (s.kind,s.id,s.version)=(o.skin_kind,o.skin_id,o.skin_version)
       WHERE a.player_id=$1 AND a.cancelled_at IS NULL AND a.expires_at>$2 ORDER BY a.vested_at,a.stage,a.id`, [request.player.id, clock.now()]);
    const occurrences: AwardList['occurrences'] = {};
    for (const row of rows) occurrences[row.occurrence_id] = { endsAt: row.ends_at.toISOString(),
      skin: { id: row.skin_id, version: row.skin_version, bytes: row.bytes, sha256: row.sha256 } };
    return { awards: rows.map(fromAwardRow), occurrences };
  });
  v1.post<{ Params: { id: string } }>('/awards/:id/ack', async request => {
    const id = request.params.id;
    const args = [id, request.player.id];
    const updated = await db.query("UPDATE awards SET state='delivered', delivered_at=$3 WHERE id=$1 AND player_id=$2 AND cancelled_at IS NULL AND state='vested' RETURNING delivered_at", [...args, clock.now()]);
    const row = updated.rows[0] ?? (await db.query('SELECT delivered_at FROM awards WHERE id=$1 AND player_id=$2 AND cancelled_at IS NULL', args)).rows[0];
    if (!row) throw new ApiError(404, 'award_not_found', 'Award not found');
    return { id, state: 'delivered', deliveredAt: row.delivered_at.toISOString() };
  });
  return { reader, hooks: vestingHooks(context.config.awardRetentionDays, context.content) };
}
