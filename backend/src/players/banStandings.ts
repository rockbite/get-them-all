import type { PoolClient } from 'pg';
import { buildSnapshot, ownPlace } from '../competition/snapshot';

// Caller holds the player FOR NO KEY UPDATE. This fences joins, claims and
// backup writes while allowing finalization to finish its award FK checks.
export async function inspectStandings(tx: PoolClient, id: string) {
  const { rows } = await tx.query(
    `SELECT b.id,b.occurrence_id FROM buckets b JOIN bucket_members m ON m.bucket_id=b.id
     WHERE m.player_id=$1 AND b.finalized_at IS NULL ORDER BY b.id FOR UPDATE OF b`, [id]);
  const events = [];
  for (const row of rows) {
    const board = await buildSnapshot(tx, row.id);
    const { place, member } = ownPlace(board, id);
    events.push({ occurrence: String(row.occurrence_id), bucket: String(row.id), revision: board.revision,
      place, score: member.score, promoted: board.entries.length - place });
  }
  const rewards = await tx.query(
    `SELECT id,occurrence_id,items FROM awards WHERE player_id=$1 AND occurrence_id=ANY($2::text[])
     AND state='vested' AND cancelled_at IS NULL ORDER BY id FOR UPDATE`, [id, events.map(e => e.occurrence)]);
  const { rows: [player] } = await tx.query(
    `SELECT campaign_score, campaign_rank_eligible(campaign_score, public_profile) AS ranked,
     ARRAY(SELECT tab FROM campaign_league_groups WHERE id=$1 ORDER BY tab) AS groups
     FROM players WHERE id=$1`, [id]);
  return { events, rewards: rewards.rows, score: player.campaign_score,
    campaign: [...(player.ranked ? ['global'] : []), ...player.groups] as string[] };
}

export async function removeStandings(tx: PoolClient, id: string, ban: string, at: Date,
  impact: Awaited<ReturnType<typeof inspectStandings>>) {
  await tx.query(`UPDATE players SET blocked=true,
    removed_campaign_score=greatest(removed_campaign_score,campaign_score,campaign_rank_score(backup->'campaign')),
    campaign_score=NULL WHERE id=$1`, [id]);
  await tx.query('UPDATE campaign_moderation_epoch SET generation=generation+1');
  for (const event of impact.events) {
    await tx.query(`INSERT INTO support_disqualifications VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,
      [event.occurrence,id,ban]);
    // Slot numbers are monotonic. retain_competition_revision preserves score_updates.
    await tx.query('DELETE FROM bucket_members WHERE occurrence_id=$1 AND player_id=$2', [event.occurrence,id]);
    await tx.query('UPDATE buckets SET revision=revision+1 WHERE id=$1', [event.bucket]);
  }
  if (impact.rewards.length) await tx.query(
    "UPDATE awards SET cancelled_at=$2 WHERE id=ANY($1::text[]) AND state='vested'",
    [impact.rewards.map(r => r.id), at]);
}
