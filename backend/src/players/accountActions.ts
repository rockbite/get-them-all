import { deleteAccount, refreshBuckets, replaceCampaign, startingCampaign } from './accountOperations';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServiceContext } from '../module';
import { transaction } from '../platform/db';
import { ApiError } from '../platform/errors';

const action = z.object({
  playerId: z.string(),
  revision: z.number().int().nonnegative(),
  requestId: z.uuid(),
});
const reset = action.extend({
  confirm: z.literal('START_OVER'),
  run: z.object({
    stations: z.array(z.number().int().nonnegative()),
    upgrades: z.array(z.string()),
    door: z.record(z.string(), z.number().int().nonnegative()),
  }),
});
const deletion = action.extend({ confirm: z.literal('DELETE_ACCOUNT') });

export function registerAccountActions(api: FastifyInstance, ctx: ServiceContext) {
  api.post('/account/start-over', async (req) => {
    const body = reset.safeParse(req.body);
    if (!body.success || body.data.playerId !== req.player.id)
      throw new ApiError(400, 'bad_request', 'Confirm the current player.');
    const { revision, requestId, run } = body.data;
    return transaction(ctx.db, async (tx) => {
      const row = (
        await tx.query(
          'SELECT blocked, backup, backup_revision, reset_request FROM players WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',
          [req.player.id],
        )
      ).rows[0];
      if (!row) throw new ApiError(410, 'account_deleted', 'This account was deleted.');
      if (row.blocked) throw new ApiError(403,'player_blocked','Player access is blocked.');
      if (row.reset_request === requestId) return { reset: true };
      if (!row.backup || row.backup_revision !== revision)
        throw new ApiError(409, 'backup_changed', 'Check the latest save before starting over.');
      const now = ctx.clock.now();
      const campaign = startingCampaign(row.backup.campaign, run, +now);
      if (!await replaceCampaign(tx, req.player.id, revision, { ...row.backup, campaign }, now, requestId))
        throw new ApiError(409, 'backup_changed', 'Check the latest save before starting over.');
      return { reset: true };
    });
  });
  api.post('/account/delete', async (req) => {
    const body = deletion.safeParse(req.body);
    if (!body.success || body.data.playerId !== req.player.id)
      throw new ApiError(400, 'bad_request', 'Confirm the current player.');
    const id = req.player.id;
    const buckets = await transaction(ctx.db, async (tx) => {
      const row = (
        await tx.query('SELECT blocked, backup_revision, deleted_at FROM players WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      if (!row || row.deleted_at) throw new ApiError(410, 'account_deleted', 'This account was deleted.');
      if (row.blocked) throw new ApiError(403,'player_blocked','Player access is blocked.');
      if (row.backup_revision !== body.data.revision)
        throw new ApiError(409, 'backup_changed', 'Refresh your profile and confirm deletion again.');
      return deleteAccount(tx, id, ctx.clock.now());
    });
    await refreshBuckets(ctx, buckets);
    return { deleted: true };
  });
}
