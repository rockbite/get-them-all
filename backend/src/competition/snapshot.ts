import type { Queryable } from '../module.js';
import { compareStanding, type Standing } from './ordering.js';

export interface Member extends Standing {
  slot: number;
  scoreUpdates: number;
  scoreAcceptedAt: string | null;
  finalPlace: number | null;
}
export interface Snapshot {
  bucketId: string;
  revision: number;
  baseRevision: number;
  final: boolean;
  capacity: number;
  entries: Member[];
}
export async function buildSnapshot(db: Queryable, bucketId: string): Promise<Snapshot> {
  // One statement supplies bucket metadata and members from the same MVCC snapshot.
  const { rows } = await db.query(
    `SELECT b.revision AS base_revision,b.revision + COALESCE(sum(m.score_updates) OVER (),0) AS revision,b.finalized_at,b.capacity,m.*
    FROM buckets b LEFT JOIN bucket_members m ON m.bucket_id=b.id WHERE b.id=$1`,
    [bucketId]
  );
  if (!rows.length) throw new Error('Missing competition bucket ' + bucketId);
  const bucket = rows[0],
    final = bucket.finalized_at !== null;
  const entries: Member[] = rows.filter(row => row.player_id !== null).map((row) => ({
    playerId: row.player_id,
    slot: row.slot_no,
    score: row.score,
    scoreRevision: Number(row.score_revision),
    scoreUpdates: Number(row.score_updates),
    scoreAcceptedAt: row.score_accepted_at?.toISOString() ?? null,
    finalPlace: row.final_place,
  }));
  entries.sort(final ? (a, b) => a.finalPlace! - b.finalPlace! : compareStanding);
  return { bucketId, revision: Number(bucket.revision), baseRevision: Number(bucket.base_revision), final, capacity: bucket.capacity, entries };
}
export function ownPlace(snap: Snapshot, playerId: string) {
  const index = snap.entries.findIndex((member) => member.playerId === playerId);
  if (index < 0) throw new Error('Member absent from standings');
  return { place: snap.entries[index].finalPlace ?? index + 1, member: snap.entries[index], bucketSize: snap.entries.length };
}
