import type { AwardStatus } from './awards/AwardInbox';
import type { Award } from './contract/awards';
import type { CalendarResponse, FinishedAward, OccurrenceDescriptor } from './contract/calendar';

export type EventEntryState =
  | { kind: 'hidden' }
  | { kind: 'upcoming'; occurrence: OccurrenceDescriptor; seconds: number }
  | { kind: 'active'; occurrence: OccurrenceDescriptor; seconds: number; joined: boolean; updateRequired: boolean }
  | { kind: 'results'; occurrenceId: string; unclaimed: number; finalized: boolean };

/** A cached calendar can still list a prize just collected on this device. The
 * inbox receipt wins. Calendar-only IDs cover a cold launch before the list loads. */
export function rewardQueue(calendarAwards: readonly FinishedAward[], inbox: readonly Award[],
  status: (award: Award) => AwardStatus, now: number) {
  const known = new Set(inbox.map(award => award.id));
  const counts = new Map<string, number>();
  const add = (id: string) => counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const award of calendarAwards) {
    if (!known.has(award.id) && Date.parse(award.expiresAt) > now) add(award.occurrenceId);
  }
  for (const award of inbox) {
    const state = status(award);
    if ((state === 'ready' || state === 'pending') && Date.parse(award.expiresAt) > now) add(award.occurrenceId);
  }
  // All awards in an occurrence have the same retention window. Finish the oldest first.
  const expiry = new Map([...calendarAwards, ...inbox].map(a => [a.occurrenceId, a.expiresAt]));
  return [...counts].sort(([a], [b]) => expiry.get(a)!.localeCompare(expiry.get(b)!) || a.localeCompare(b))
    .map(([occurrenceId, count]) => ({ occurrenceId, count }));
}

export function eventEntryState(input: {
  unlocked: boolean;
  nowMs: number;
  calendar: Pick<CalendarResponse, 'active' | 'next' | 'previous'> | null;
  checkingAwards?: boolean;
  hasSave(id: string): boolean;
  claimable: readonly { occurrenceId: string; count: number }[];
}): EventEntryState {
  const { calendar, nowMs } = input;
  if (!calendar || !Number.isFinite(nowMs)) return { kind: 'hidden' };
  const { active, next, previous } = calendar;
  const live = active && nowMs < Date.parse(active.occurrence.endsAt);
  const pending = input.claimable.find(award => award.count > 0 && (!live || award.occurrenceId !== active.occurrence.id));
  if (pending) return {
    kind: 'results', occurrenceId: pending.occurrenceId, unclaimed: pending.count,
    finalized: active?.occurrence.id !== pending.occurrenceId &&
      (previous?.occurrence.id !== pending.occurrenceId || previous.finalized),
  };
  // The cached calendar can still call the expiring event active until the boundary refresh returns.
  if (active && !live && (active.joined || input.hasSave(active.occurrence.id)))
    return { kind: 'results', occurrenceId: active.occurrence.id, unclaimed: 0, finalized: false };
  if (previous && (!previous.finalized || input.checkingAwards))
    return { kind: 'results', occurrenceId: previous.occurrence.id, unclaimed: 0, finalized: previous.finalized };
  if (!input.unlocked) return { kind: 'hidden' };
  if (live) return {
    kind: 'active', occurrence: active.occurrence,
    seconds: Math.ceil((Date.parse(active.occurrence.endsAt) - nowMs) / 1000),
    joined: active.joined || input.hasSave(active.occurrence.id), updateRequired: !active.eligibility.eligible,
  };
  if (next) {
    const seconds = Math.max(0, Math.ceil((Date.parse(next.occurrence.startsAt) - nowMs) / 1000));
    if (seconds <= 86400) return { kind: 'upcoming', occurrence: next.occurrence, seconds };
  }
  return { kind: 'hidden' };
}
