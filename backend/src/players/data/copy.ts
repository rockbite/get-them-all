import type { PoolClient } from 'pg';
import { defaultProfile } from '../../../../src/lte/contract/publicProfile';
import { openingCampaign } from '../openingCampaign';
import { AdminError } from '../../admin/occurrences';
import type { ServiceContext } from '../../module';
import { readSave, type Save } from './save';
import { hash } from './undo';
import { checkJournals, copiedClaims, gameplayV1, mapCampaign, restoreEmptyQuests } from './copyCampaign';
import { mapEvents } from './copyEvents';
import type { PlayerRow, Request } from './actions';

export interface Side {
  id: string;
  name: string;
  revision: number;
  savedAt: Date | null;
  save: Save | null;
  walletRevision?: number;
}

async function side(tx: PoolClient, row: PlayerRow, role: string): Promise<Side> {
  if (row.blocked) throw new AdminError(role + ' is blocked and ineligible. Resolve moderation first.', 403);
  let save: Save | null;
  try { save = row.backup ? readSave(row.backup, row.id) : null; }
  catch (error) {
    if (error instanceof AdminError) throw new AdminError(role + ' · ' + error.message, error.statusCode);
    throw error;
  }
  if (save) checkJournals(save, role);
  const wallet = await tx.query(
    `SELECT w.revision, EXISTS (SELECT 1 FROM legacy_ticket_operations op
        WHERE op.receipt_id=w.receipt_id AND op.player_id=p.player_id AND op.state='reserved') AS pending
      FROM legacy_ticket_players p JOIN legacy_ticket_wallets w USING(receipt_id)
      WHERE p.player_id=$1 FOR SHARE OF w`, [row.id]);
  if (wallet.rows[0]?.pending) throw new AdminError(role + ' has a reserved legacy ad ticket. Settle it and sync.', 409);
  return { id: row.id, name: profile(row, save).name, revision: row.revision, savedAt: row.saved_at,
    save, walletRevision: wallet.rows[0]?.revision };
}

function profile(row: PlayerRow, save: Save | null) {
  return row.public_profile ?? save?.profile ?? defaultProfile(row.installation_id);
}

interface Prior {
  snapshot: unknown;
  after_revision: number;
  expires_at: Date;
  changed_fields: { copiedClaims?: ReturnType<typeof copiedClaims> };
}

export async function prepareCopy(ctx: ServiceContext, tx: PoolClient, row: PlayerRow, request: Request,
  origin?: PlayerRow, prior?: Prior) {
  const { player, created } = request;
  const before = await side(tx, row, 'Destination');
  const current = before.save;
  const source = origin && await side(tx, origin, 'Source');
  if (source && !source.save) throw new AdminError('Source has no cloud save. Sync the source first.');
  const incoming = source?.save ?? (prior?.snapshot ? readSave(prior.snapshot, player) : null);
  if (incoming && prior) checkJournals(incoming, 'Backup');
  const run = await mapEvents(ctx, tx, incoming, current, player, row.client_version, created, !!prior);
  const campaign = mapCampaign(incoming?.campaign ?? openingCampaign(created), current?.campaign, created);
  if (!incoming && current && prior) {
    if (row.revision === prior.after_revision) {
      // Also covers older backups that predate the copied claim markers.
      delete campaign.dailyQuests;
      campaign.questsClaimed = [];
    } else {
      restoreEmptyQuests(campaign, current.campaign, prior.changed_fields.copiedClaims);
    }
  }
  // A genuinely empty backup is JSON null. Keep an opening campaign instead
  // if later ownership or a claim needs a durable journal in the save.
  const keepJournal = run.events.length || campaign.gemPurchaseReceipts?.length || campaign.lteAwardsApplied?.length ||
    campaign.consumableReceipts?.length || Object.keys(campaign.puzzleRewards ?? {}).length || campaign.puzzlesAccepted?.length || campaign.premiumStarterReceipt || campaign.starterPackReceipt ||
    campaign.permanentProfitReceipt || campaign.dailyCash || campaign.dailyQuests || campaign.supplyRun ||
    campaign.questsClaimed.length || campaign.lastAdGrant || campaign.lastTicketGrant || campaign.lastLegacyTicketGrant ||
    campaign.lastBalloonOfferAd || campaign.lastManagerEvent || campaign.immediateUpgradeUses;
  const next = incoming || keepJournal ? readSave({
    version: 1, profile: current?.profile ?? profile(row, current), campaign, events: run.events,
  }, player) : null;
  if (!incoming && next) run.notes.push('Opening venue with retained purchase and reward history.');
  if (Buffer.byteLength(JSON.stringify(next)) > 4 * 1024 * 1024 - 1024)
    throw new AdminError('Combined save exceeds the released client upload limit.', 409);
  const comparison = { source, before, after: { ...before, save: next }, warnings: run.warnings, notes: run.notes };
  return {
    next, comparison, expiry: prior?.expires_at, later: prior ? row.revision - prior.after_revision : 0,
    deadline: run.deadline, rows: [], fields: {
      copyVersion: 1, campaign: gameplayV1, copiedClaims: !current && next ? copiedClaims(next.campaign) : undefined,
    },
    requestHash: hash({ request, row, origin, prior, next, evidence: run.evidence,
      wallets: [before.walletRevision, source?.walletRevision], warnings: run.warnings, notes: run.notes }),
  };
}
