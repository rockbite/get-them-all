import { randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { ServiceContext } from '../module';
import { buildSnapshot, cacheSnapshot } from '../competition/standings';
import type { Campaign } from './data/save';

// The authenticated game can send older, sparse saves. Support validates the
// full cloud save separately. Only account-owned benefits cross this boundary.
export function startingCampaign(previous: Partial<Campaign>, run: object, savedAt: number) {
  const managers: Campaign['managers'] = {};
  if (previous.premiumStarterReceipt) managers.nasser = previous.managers?.nasser ?? { level: 1, cards: 0 };
  if (previous.starterPackReceipt && previous.managers?.['smiling-president'])
    managers['smiling-president'] = previous.managers['smiling-president'];
  const adBreaks = previous.adBreaks as { purchaseProtectedUntil?: number } | undefined;
  return {
    version: 3, wheelCatalog: 1, legacyGateMigration: 1, location: 0, levelIndex: 0,
    run, savedAt, createdAt: previous.createdAt,
    gems: previous.gems ?? '0', adTickets: previous.adTickets ?? '0',
    puzzleRewards: previous.puzzleRewards,
    puzzlesAccepted: previous.puzzlesAccepted,
    starterPackReceipt: previous.starterPackReceipt,
    permanentProfitReceipt: previous.permanentProfitReceipt,
    ...(previous.premiumStarterReceipt || previous.starterPackReceipt ? {
      premiumStarterReceipt: previous.premiumStarterReceipt,
      goldenDoorEnabled: previous.premiumStarterReceipt ? previous.goldenDoorEnabled : undefined,
      managers,
      // A scripted venue gift is a number. Only unopened Big Boxes survive.
      managerGiftBoxes: Array.isArray(previous.managerGiftBoxes)
        ? previous.managerGiftBoxes.filter(box => Array.isArray(box) && box.length === 6) : [],
    } : {}),
    lteGemTransfer: previous.lteGemTransfer,
    adBreaks: { purchaseProtectedUntil: adBreaks?.purchaseProtectedUntil },
    bannerExempt: previous.bannerExempt,
    gemPurchaseReceipts: previous.gemPurchaseReceipts ?? [],
    lteAwardsApplied: previous.lteAwardsApplied ?? [],
    consumableReceipts: previous.consumableReceipts,
    consumableStock: previous.consumableStock, consumableUntil: previous.consumableUntil,
    lastTicketGrant: previous.lastTicketGrant, lastLegacyTicketGrant: previous.lastLegacyTicketGrant,
    lastAdGrant: previous.lastAdGrant, lastBalloonOfferAd: previous.lastBalloonOfferAd,
    dailyCash: previous.dailyCash,
    lastManagerEvent: previous.lastManagerEvent, managerEventId: previous.managerEventId,
    managerEventCards: previous.managerEventCards,
  };
}

// Callers own authorization and the live player FOR UPDATE lock. Advancing the
// fence also tells rank_campaign_backup to accept a lower score.
export async function replaceCampaign(tx: PoolClient, id: string, revision: number, save: object | null, now: Date, requestId?: string) {
  const result = await tx.query(`UPDATE players SET backup=$2,backup_time=$3,backup_revision=backup_revision+1,
    reset_revision=backup_revision+1, reset_request=coalesce($4,reset_request)
    WHERE id=$1 AND backup_revision=$5 AND deleted_at IS NULL
      AND ($4::uuid IS NOT NULL OR $2::jsonb IS NULL OR campaign_rank_score($2::jsonb->'campaign') IS NOT NULL)`,
    [id, save, now, requestId, revision]);
  return result.rowCount === 1;
}

export async function deleteAccount(tx: PoolClient, id: string, now: Date) {
  const affected = (
    await tx.query(
      'UPDATE buckets SET revision=revision+1 WHERE id IN (SELECT bucket_id FROM bucket_members WHERE player_id=$1) RETURNING id',
      [id],
    )
  ).rows;
  await tx.query('DELETE FROM awards WHERE player_id=$1', [id]);
  await tx.query('DELETE FROM award_claim_receipts WHERE player_id=$1', [id]);
  await tx.query('DELETE FROM sword_push_devices WHERE player_id=$1', [id]);
  await tx.query('DELETE FROM bucket_members WHERE player_id=$1', [id]);
  await tx.query('DELETE FROM config_enrollments WHERE player_id=$1', [id]);
  await tx.query('DELETE FROM remote_config_members WHERE player_id=$1', [id]);
  // A reserved ticket might already have delivered its local reward. Keep that debit
  // when Play or StoreKit restores this purchase on a fresh guest after account deletion.
  await tx.query(`UPDATE legacy_ticket_operations SET player_id=NULL,
    state=CASE WHEN state='reserved' THEN 'committed' ELSE state END WHERE player_id=$1`, [id]);
  await tx.query('DELETE FROM legacy_ticket_players WHERE player_id=$1', [id]);
  await tx.query('DELETE FROM player_sessions WHERE player_id=$1', [id]);
  // Keep a tombstone so an old device cannot register a new guest over a deleted player's local campaign.
  await tx.query(
    `UPDATE players SET deleted_at=$2,blocked=true,installation_id=$3,secret_hash=$4,
    public_profile=NULL,detected_country=NULL,backup=NULL,backup_time=NULL,recovery_hash=NULL,firebase_subject=NULL,firebase_method=NULL,firebase_methods='{}',reset_request=NULL WHERE id=$1`,
    [id, now, randomUUID(), randomBytes(32)],
  );
  return affected.map((r) => String(r.id));
}

export async function refreshBuckets(ctx: ServiceContext, buckets: string[]) {
  // Durable bucket revisions already invalidate stale snapshots on a cache miss or failure.
  for (const id of buckets) {
    try { await cacheSnapshot(ctx, await buildSnapshot(ctx.db, id)); }
    catch { ctx.log.warn('Deleted player standings will refresh on the next read'); }
  }
}
