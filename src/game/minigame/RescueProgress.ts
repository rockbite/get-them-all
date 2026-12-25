import type { GameAnalyticsState } from '../../analytics/GameAnalyticsState';
import type { RescueRewardClaims } from './RescueRewards';

/** Acceptance is gameplay state, independent of whether analytics is enabled or gems were earned. */
export function readAcceptedPuzzles(value: unknown, rewards: RescueRewardClaims,
  analytics: Pick<GameAnalyticsState, 'puzzleAttempts' | 'pending'>): number[] {
  if (value !== undefined) {
    if (!Array.isArray(value) || value.some(id => !Number.isSafeInteger(id) || id < 1)
      || new Set(value).size !== value.length) throw Error('Invalid saved puzzle acceptance history');
    return [...value];
  }
  // Older builds saved rewards and playable-attempt counters, but no acceptance ledger.
  // Keep known played IDs without consuming earlier puzzles that the player skipped.
  const accepted = new Set(Object.keys(rewards).map(Number));
  for (const id of Object.keys(analytics.puzzleAttempts ?? {})) accepted.add(Number(id));
  for (const event of analytics.pending) {
    const id = event.params.puzzle_id;
    if (event.name === 'puzzle' && event.params.action === 'accept' && typeof id === 'number'
      && Number.isSafeInteger(id) && id > 0) accepted.add(id);
  }
  return [...accepted].sort((a, b) => a - b);
}
