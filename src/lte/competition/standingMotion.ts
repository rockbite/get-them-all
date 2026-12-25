import { playerSaveKey } from '../../storage/playerSaveScope';
import type { StandingsResponse } from '../contract/competition';

const lastStanding = playerSaveKey('last-viewed-event-standing');

/** The bucket slot identifies the member even if their public name or portrait changes. */
export function rememberStanding(storage: Pick<Storage, 'getItem' | 'setItem'>,
  data: Pick<StandingsResponse, 'occurrenceId' | 'bucketId' | 'capacity'> & { self: { slot: number; place: number } }): number {
  const { occurrenceId, bucketId, self } = data;
  try {
    const key = JSON.stringify([occurrenceId, bucketId, self.slot]);
    const saved = storage.getItem(lastStanding);
    const current = JSON.stringify({ key, place: self.place });
    if (current !== saved) storage.setItem(lastStanding, current);
    const last = saved && JSON.parse(saved);
    if (last?.key === key && Number.isInteger(last.place) && last.place >= 1 && last.place <= data.capacity) return last.place;
  } catch { /* Storage may be disabled or contain an older record. */ }
  return self.place;
}

export interface StandingPosition { place: number; y: number; height: number }

/** Lay out the previous order using only opponents actually returned by the server. */
export function rankTravel(rows: readonly StandingPosition[], self: StandingPosition, previous: number) {
  const from = new Map<number, number>();
  let start = self.y;
  for (const row of rows) {
    if (row.place > self.place && row.place <= previous) {
      from.set(row.place, row.y - self.height);
      start = row.y + row.height - self.height;
    } else if (row.place < self.place && row.place >= previous) {
      from.set(row.place, row.y + self.height);
      start = Math.min(start, row.y);
    }
  }
  // Across an omitted range, indicate the direction without inventing competitors.
  if (start === self.y && previous !== self.place) start += Math.sign(previous - self.place) * self.height * .45;
  from.set(self.place, start);
  return from;
}
