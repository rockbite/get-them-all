import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { ServiceContext } from '../module';
import { backupWrite, backupHead } from '../players/backupContract';
import { transaction } from '../platform/db';
import { ApiError } from '../platform/errors';

const claim = backupWrite.extend({
  requestId: z.uuid(), sourceRevision: z.number().int().nonnegative(),
  awardIds: z.array(z.string().min(1).max(240)).min(1).max(1000),
});
export function registerAwardClaims(api: FastifyInstance, ctx: ServiceContext) {
  api.post('/account/award-claims', { bodyLimit: 4 * 1024 * 1024 }, async req => {
    const parsed = claim.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'bad_request', 'Invalid account request.');
    const body = parsed.data, id = req.player.id;
    if (body.playerId !== id || body.snapshot.events.some(e => e.playerId !== id))
      throw new ApiError(409, 'account_changed', 'Reopen your profile to check your account.');
    const ids = new Set(body.awardIds);
    const applied = body.snapshot.campaign.lteAwardsApplied;
    if (ids.size !== body.awardIds.length || !Array.isArray(applied) || body.awardIds.some(id => !applied.includes(id)))
      throw new ApiError(400, 'bad_request', 'Invalid award receipts.');
    const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    return transaction(ctx.db, async tx => {
      // Same lock as ordinary backup writes and account deletion; no award can commit
      // independently of its resulting backup. A request receipt survives a lost response.
      const { rows: [player] } = await tx.query(
        'SELECT blocked,backup_revision,reset_revision,reward_revision FROM players WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [id]);
      if (!player) throw new ApiError(410, 'account_deleted', 'This account was deleted.');
      if (player.blocked) throw new ApiError(403,'player_blocked','Player access is blocked.');
      const { rows: [receipt] } = await tx.query(
        'SELECT request_hash,response FROM award_claim_receipts WHERE player_id=$1 AND request_id=$2', [id, body.requestId]);
      if (receipt) {
        if (receipt.request_hash !== hash) throw new ApiError(409, 'claim_changed', 'The claim request changed.');
        return receipt.response;
      }
      if (body.sourceRevision < player.reset_revision)
        throw new ApiError(409, 'progress_reset', 'Progress was restarted on another device.');
      if (body.sourceRevision < player.reward_revision)
        throw new ApiError(409, 'reward_conflict', 'Another device saved rewards.');
      if (body.revision !== player.backup_revision)
        throw new ApiError(409, 'save_conflict', 'Another device saved progress.');
      const { rows: awards } = await tx.query(
        'SELECT id,state,expires_at FROM awards WHERE player_id=$1 AND cancelled_at IS NULL AND id=ANY($2::text[]) ORDER BY id FOR UPDATE', [id, body.awardIds]);
      if (awards.length !== ids.size) throw new ApiError(404, 'award_not_found', 'Award not found');
      const now = ctx.clock.now();
      if (awards.some(a => a.state === 'vested' && a.expires_at <= now))
        throw new ApiError(409, 'award_expired', 'Award expired.');
      // Delivered receipts may still be in the client's saved journal after a restart.
      // The revision fence above prevents a stale device from claiming them again.
      const { rows: [head] } = await tx.query(
        `UPDATE players SET backup=$2,backup_revision=backup_revision+1,backup_time=$3,
         reward_revision=backup_revision+1 WHERE id=$1 RETURNING ${backupHead}`,
        [id, body.snapshot, now]);
      await tx.query("UPDATE awards SET state='delivered',delivered_at=$3 WHERE player_id=$1 AND cancelled_at IS NULL AND id=ANY($2::text[]) AND state='vested'", [id, body.awardIds, now]);
      const response = { ...head, requestId: body.requestId, awardIds: body.awardIds };
      await tx.query('INSERT INTO award_claim_receipts(player_id,request_id,request_hash,response,created_at) VALUES($1,$2,$3,$4,$5)',
        [id, body.requestId, hash, response, now]);
      return response;
    }, 'reward_claim');
  });
}
