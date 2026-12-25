import type { PoolClient } from 'pg';
import type { OccurrenceRow } from '../calendar/window';

const TARGET_SIZE = 180;
const MINIMUM_FORECAST = 50;
const LOOKBACK_MS = 3 * 60 * 60 * 1000;

export type FillChoice = { kind: 'existing'; bucketId: string } | { kind: 'new' };
export type ChooseBucket = (
  tx: PoolClient,
  input: { occurrence: OccurrenceRow; playerId: string; now: Date }
) => Promise<FillChoice>;

export const fillByJoinForecast: ChooseBucket = async (tx, { occurrence, now }) => {
  const { rows: [newest] } = await tx.query(
    'SELECT id, member_count FROM buckets WHERE occurrence_id=$1 ORDER BY bucket_no DESC LIMIT 1',
    [occurrence.id]
  );
  if (!newest) return { kind: 'new' };

  const current = { kind: 'existing', bucketId: newest.id } as const;
  const observedMs = Math.min(LOOKBACK_MS, now.getTime() - occurrence.startsAt.getTime());
  if (newest.member_count < TARGET_SIZE || observedMs <= 0) return current;

  // The incoming player fills one seat. Stop the indexed lookup as soon as the
  // observed rate supports the other 49, even if thousands joined recently.
  const remainingMs = occurrence.endsAt.getTime() - now.getTime();
  const requiredJoins = Math.ceil((MINIMUM_FORECAST - 1) * observedMs / remainingMs);
  const recent = await tx.query(
    `SELECT 1 FROM bucket_members WHERE occurrence_id=$1 AND joined_at BETWEEN $2 AND $3
     LIMIT 1 OFFSET $4`,
    [occurrence.id, new Date(now.getTime() - observedMs), now, requiredJoins - 1]
  );
  return recent.rowCount ? { kind: 'new' } : current;
};
