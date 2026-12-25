import { verifyLegacyAppleSignature } from './legacyApplePurchase';
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import identity from '../../../config/app.json';
import { transaction } from '../platform/db';
import { ApiError } from '../platform/errors';
import type { PoolClient } from 'pg';
import type { ServiceContext } from '../module';

const base = '/legacy-ad-tickets';
const claim = z.union([
  z.object({ purchaseToken: z.string().min(1).max(4096).regex(/^\S+$/) }).strict(),
  z.object({ signedTransactionInfo: z.string().min(1).max(15000) }).strict(),
]);
const operation = z.object({
  receiptId: z.string().regex(/^[a-f0-9]{64}$/),
  operationId: z.string().min(1).max(192).regex(/^[\w.:-]+$/),
});
const settle = operation.extend({ committed: z.boolean() }).strict();
const walletColumns = 'w.receipt_id AS "receiptId", w.remaining::text, w.revision';
const linkedWallet = ' FROM legacy_ticket_wallets w JOIN legacy_ticket_players p USING(receipt_id) WHERE p.player_id=$1';

// Serialize mutations against final account deletion, including a slow store claim
// whose authentication completed before provider verification.
async function lockPlayer(tx: PoolClient, playerId: string) {
  const result = await tx.query('SELECT id FROM players WHERE id=$1 AND deleted_at IS NULL FOR SHARE', [playerId]);
  if (!result.rowCount) throw new ApiError(410, 'account_deleted', 'Player no longer active.');
}

async function validatePurchase(proofFields: { platform: 'GOOGLE'; purchaseToken: string; packageName: string } |
    { platform: 'APPLE'; transactionId: string }, ctx: ServiceContext) {
  const response = await fetch(ctx.config.purchaseValidatorUrl + '/api/v1/verify', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json', 'x-game-client-id': identity.appId },
    body: JSON.stringify({ ...proofFields, productId: identity.appId + '.no_ads' }),
  }).catch(() => { throw new ApiError(503, 'validator_unavailable', 'Purchase validation unavailable.'); });
  const proof = await response.json().catch(() => null);
  if (response.status === 401 && proof?.error === 'Invalid Purchase')
    throw new ApiError(403, 'invalid_purchase', 'Legacy purchase could not be verified.');
  if (!response.ok || proof?.success !== true || typeof proof.transactionId !== 'string' || !proof.transactionId ||
      (proofFields.platform === 'APPLE' && proof.transactionId !== proofFields.transactionId))
    throw new ApiError(503, 'validator_unavailable', 'Purchase validation unavailable.');
}

export function registerLegacyAdTickets(api: FastifyInstance, ctx: ServiceContext) {
  api.get(base, async (req, reply) => {
    const { rows } = await ctx.db.query('SELECT ' + walletColumns + linkedWallet, [req.player.id]);
    return rows[0] ?? reply.type('application/json').send('null');
  });
  api.post(base + '/claim', async (req) => {
    const parsed = claim.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'bad_request', 'Store purchase proof is required.');
    let original: string;
    if ('purchaseToken' in parsed.data) {
      original = parsed.data.purchaseToken;
      await validatePurchase({ platform: 'GOOGLE', packageName: identity.appId, purchaseToken: original }, ctx);
    } else {
      const receipt = await verifyLegacyAppleSignature(parsed.data.signedTransactionInfo, ctx.config.appAppleId);
      await validatePurchase({ platform: 'APPLE', transactionId: receipt.current }, ctx);
      original = 'apple:' + receipt.original;
    }
    // Never persist a bearer receipt. The original ID survives StoreKit transaction restoration.
    const receiptId = createHash('sha256').update(original).digest('hex');
    return transaction(ctx.db, async (tx) => {
      await lockPlayer(tx, req.player.id);
      await tx.query('INSERT INTO legacy_ticket_wallets(receipt_id) VALUES ($1) ON CONFLICT DO NOTHING', [receiptId]);
      await tx.query('INSERT INTO legacy_ticket_players(player_id,receipt_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
        [req.player.id, receiptId]);
      const { rows } = await tx.query('SELECT ' + walletColumns + linkedWallet, [req.player.id]);
      if (rows[0]?.receiptId !== receiptId)
        throw new ApiError(409, 'different_purchase', 'This player already restored another legacy purchase.');
      return rows[0];
    });
  });
  async function update(playerId: string, receiptId: string, operationId: string, committed?: boolean) {
    return transaction(ctx.db, async (tx) => {
      await lockPlayer(tx, playerId);
      const { rows: [wallet] } = await tx.query('SELECT ' + walletColumns + linkedWallet +
        ' AND w.receipt_id=$2 FOR UPDATE OF w', [playerId, receiptId]);
      if (!wallet) throw new ApiError(404, 'wallet_missing', 'Restore the original purchase.');
      const args = [receiptId, operationId, playerId];
      const { rows: [previous] } = await tx.query(
        'SELECT state,player_id FROM legacy_ticket_operations WHERE receipt_id=$1 AND operation_id=$2', args.slice(0, 2));
      if (previous && previous.player_id !== playerId)
        throw new ApiError(409, 'operation_owner', 'This operation belongs to another player.');
      let status = previous?.state as string | undefined;
      let delta = 0;
      if (!status) {
        if (committed === true) throw new ApiError(409, 'unknown_operation', 'Reserve the ticket first.');
        status = committed === false ? 'refunded' : wallet.remaining === '0' ? 'exhausted' : 'reserved';
        if (status === 'reserved') delta = -1;
        await tx.query('INSERT INTO legacy_ticket_operations(receipt_id,operation_id,player_id,state) VALUES($1,$2,$3,$4)',
          [...args, status]);
      } else if (status === 'reserved' && committed !== undefined) {
        status = committed ? 'committed' : 'refunded';
        if (!committed) delta = 1;
        await tx.query('UPDATE legacy_ticket_operations SET state=$3 WHERE receipt_id=$1 AND operation_id=$2',
          [receiptId, operationId, status]);
      }
      if (!delta) return { ...wallet, status };
      const { rows: [changed] } = await tx.query(
        'UPDATE legacy_ticket_wallets SET remaining=remaining+$2,revision=revision+1 WHERE receipt_id=$1 RETURNING remaining::text,revision',
        [receiptId, delta]);
      return { receiptId, ...changed, status };
    });
  }
  api.post(base + '/reserve', async (req) => {
    const parsed = operation.strict().safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'bad_request', 'Invalid ticket operation.');
    return update(req.player.id, parsed.data.receiptId, parsed.data.operationId);
  });
  api.post(base + '/settle', async (req) => {
    const parsed = settle.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'bad_request', 'Invalid ticket settlement.');
    return update(req.player.id, parsed.data.receiptId, parsed.data.operationId, parsed.data.committed);
  });
}
