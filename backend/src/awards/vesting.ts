import type { PoolClient, QueryResultRow } from 'pg';
import type { ContentApi } from '../content/repo';
import type { CompetitionAwardHooks } from '../competition/hooks';
import { compareScores } from '../../../src/lte/contract/competition';
import { parseAward } from '../../../src/lte/contract/awards';
import { canonicalThreshold } from '../../../src/lte/content/canonicalThreshold';
import { readRewardPack } from '../../../src/lte/content/readRewardPack';
import { stageReward, rankReward } from '../../../src/lte/content/rewards';
import type { RewardItem, RewardPackDoc } from '../../../src/lte/content/types';

export function fromAwardRow(row: QueryResultRow) {
  return parseAward({ id: row.id, occurrenceId: row.occurrence_id, kind: row.kind, stage: row.stage, place: row.place,
    rewardPack: row.reward_pack, items: row.items, state: row.state, vestedAt: row.vested_at.toISOString(),
    expiresAt: row.expires_at.toISOString(), deliveredAt: row.delivered_at?.toISOString() });
}
interface Pinned { thresholds: string[]; pack: RewardPackDoc; ref: string }
interface Slot { player: string; stage: number; place: number | null; items: readonly RewardItem[] }

export function vestingHooks(retentionDays: number, content: ContentApi): CompetitionAwardHooks {
  const cache = new Map<string, Pinned>();
  async function pinned(tx: PoolClient, id: string) {
    const cached = cache.get(id);
    if (cached) return cached;
    // Use the caller's connection even on a cold cache: all pool connections may already hold bucket locks.
    const { rows: [row] } = await tx.query(
      'SELECT balance_id,balance_version,reward_pack_id,reward_pack_version FROM occurrences WHERE id=$1', [id]);
    if (!row) throw new Error('Missing award occurrence ' + id);
    const balance = await content.load('balance', row.balance_id, row.balance_version, tx);
    const pack = await content.load('reward-pack', row.reward_pack_id, row.reward_pack_version, tx);
    const settings = (balance.json as { settings: { milestoneThresholds: string[] } }).settings;
    const thresholds = settings.milestoneThresholds.map(canonicalThreshold);
    const result = { thresholds, pack: readRewardPack(pack.json), ref: row.reward_pack_id + '@' + row.reward_pack_version };
    cache.set(id, result);
    return result;
  }
  async function insert(tx: PoolClient, occurrence: string, pin: Pinned, slots: Slot[], at: Date) {
    if (!slots.length) return [];
    const result = await tx.query(
      `INSERT INTO awards(id,occurrence_id,player_id,kind,stage,place,reward_pack,items,state,vested_at,expires_at)
       SELECT o.id || '.' || s.player || '.' || CASE WHEN s.stage=0 THEN 'rank' ELSE 's' || s.stage END,
         o.id,s.player,CASE WHEN s.stage=0 THEN 'rank' ELSE 'stage' END,s.stage,s.place,$2,s.items,'vested',$3,
         o.ends_at + $4 * interval '1 day'
       FROM occurrences o, jsonb_to_recordset($5::jsonb) AS s(player text,stage integer,place integer,items jsonb)
       WHERE o.id=$1 ON CONFLICT (id) DO NOTHING RETURNING *`,
      [occurrence, pin.ref, at, retentionDays, JSON.stringify(slots)]);
    return result.rows.map(fromAwardRow).sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0));
  }
  return {
    async onScoreAccepted(tx, e) {
      const pin = await pinned(tx, e.occurrenceId);
      if (!pin.thresholds.some(t => compareScores(e.previousScore, t) < 0 && compareScores(e.score, t) >= 0)) return [];
      const { rows: [row] } = await tx.query("SELECT COALESCE(MAX(stage),0) AS watermark FROM awards WHERE occurrence_id=$1 AND player_id=$2 AND kind='stage'", [e.occurrenceId, e.playerId]);
      const slots: Slot[] = [];
      for (let i = row.watermark; i < pin.thresholds.length && compareScores(e.score, pin.thresholds[i]) >= 0; i++) {
        const items = stageReward(pin.pack, i + 1);
        if (items.length) slots.push({ player: e.playerId, stage: i + 1, place: null, items });
      }
      return insert(tx, e.occurrenceId, pin, slots, e.acceptedAt);
    },
    async onBucketFinalized(tx, e) {
      const pin = await pinned(tx, e.occurrenceId);
      const slots = e.places.filter(p => compareScores(p.score, pin.thresholds[0]) >= 0)
        .map(p => ({ player: p.playerId, stage: 0, place: p.place, items: rankReward(pin.pack, p.place) }));
      await insert(tx, e.occurrenceId, pin, slots, e.finalizedAt);
    },
  };
}
