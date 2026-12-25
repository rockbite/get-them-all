import type { Message } from '../../localization';

const hour = 3600000;
export const reminders = {
  earnings: { id: 17002, body: 'Your offline earnings are ready to collect.' },
  quest: { id: 17006, body: 'Your event quest reward is ready.' },
  cards: { id: 17007, body: 'New cards are available in the event shop.' },
  event: { id: 17004, body: 'A new event is open.' },
  crate: { id: 17005, body: 'Your free event box is ready.' },
} as const satisfies Record<string, { id: number; body: Message }>;
export type ReminderKind = keyof typeof reminders;
export interface Reminder {
  kind: ReminderKind;
  at: number;
  expires: number;
  occurrence?: string;
}
export interface ReminderState {
  earningsIn?: number;
  event?: { id: string; starts: number; ends: number };
  visit?: { id: string; ends: number; crateAt?: number; questReady: boolean; cardsAt?: number };
}

function daytime(time: number) {
  const date = new Date(time);
  if (date.getHours() >= 21) date.setDate(date.getDate() + 1);
  else if (date.getHours() >= 9) return time;
  date.setHours(9, 0, 0, 0);
  return +date;
}

/** Choose up to two verified actions per absence. Expired event actions drop out after quiet hours or spacing. */
export function reminderPlan(now: number, state: ReminderState, lastDelivery = 0): Reminder[] {
  const candidates: Reminder[] = [];
  const horizon = now + 7 * 24 * hour;
  function add(kind: ReminderKind, due: number, expires = horizon, occurrence?: string) {
    const at = daytime(Math.max(now + hour, due, lastDelivery + 24 * hour));
    if (Number.isFinite(at) && at < Math.min(expires, horizon))
      candidates.push({ kind, at, expires: Math.min(expires, horizon), ...(occurrence ? { occurrence } : {}) });
  }
  const visit = state.visit;
  if (visit) {
    if (visit.crateAt !== undefined) add('crate', visit.crateAt, visit.ends, visit.id);
    if (visit.questReady) add('quest', now, visit.ends, visit.id);
    if (visit.cardsAt !== undefined) add('cards', visit.cardsAt, visit.ends, visit.id);
  }
  if (state.event && state.event.starts > now) add('event', state.event.starts, state.event.ends, state.event.id);
  if (!visit && state.earningsIn !== undefined) add('earnings', now + state.earningsIn);
  candidates.sort((a, b) => a.at - b.at);
  const plan: Reminder[] = [];
  for (const reminder of candidates) {
    const previous = plan.at(-1);
    const at = previous ? daytime(Math.max(reminder.at, previous.at + 24 * hour)) : reminder.at;
    if (at < reminder.expires) plan.push({ ...reminder, at });
    if (plan.length === 2) break;
  }
  return plan;
}
