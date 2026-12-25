import type { PoolClient } from 'pg';
import type { Award } from '../../../src/lte/contract/awards';

export interface CompetitionAwardHooks {
  /** A higher score was accepted. Returns the awards this call created, possibly none. */
  onScoreAccepted(
    tx: PoolClient,
    event: {
      occurrenceId: string;
      playerId: string;
      bucketId: string;
      previousScore: string;
      score: string;
      acceptedAt: Date;
    }
  ): Promise<readonly Award[]>;

  /** A bucket was finalized. `places` lists every member once, places 1..n with no gaps. */
  onBucketFinalized(
    tx: PoolClient,
    event: {
      occurrenceId: string;
      bucketId: string;
      finalizedAt: Date;
      places: readonly { playerId: string; place: number; score: string }[];
    }
  ): Promise<void>;
}
