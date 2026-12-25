import { routes, visitDuration } from './Routes';
import { guestParties, visitorNames } from './Visitors';

/** Numeric manifest only. Walkers, meshes and physics objects are never serialized. */
export interface TrafficSave {
  due?: number[];
  timetablePromo?: number;
  pending: number[];
  returning: number[];
  passengers: number;
  route: number;
  nextRoute: number;
  wait: number;
  elapsed: number;
  load: number;
  dueRush: number;
  robotLeft: number;
  paradeLeft: number;
  friendClock: number;
  friend: number;
  guestClock?: number;
  guestTurn?: number;
  guestTimers?: number[];
}
export function readTraffic(value: unknown): TrafficSave | undefined {
  if (!value || typeof value !== 'object') return;
  const s = value as TrafficSave;
  const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const counts = (v: unknown) => Array.isArray(v) && v.length === visitorNames.length && v.every(natural);
  if (!counts(s.pending) || !counts(s.returning)) return;
  if (![s.passengers, s.load, s.nextRoute, s.friend].every(natural)) return;
  if (![s.wait, s.elapsed, s.dueRush, s.robotLeft, s.paradeLeft, s.friendClock].every(n => Number.isFinite(n) && n >= 0)) return;
  if (!Number.isInteger(s.route) || s.route < -1 || s.route >= routes.length || s.nextRoute >= routes.length || s.elapsed > visitDuration + .1) return;
  if (s.guestTimers !== undefined && (!Array.isArray(s.guestTimers) || s.guestTimers.length !== guestParties.length - 1 ||
    !s.guestTimers.every(n => Number.isFinite(n) && n >= 0))) return;
  if (s.guestTurn !== undefined && !natural(s.guestTurn)) return;
  if (s.guestClock !== undefined && !(Number.isFinite(s.guestClock) && s.guestClock >= 0)) return;
  if (s.due !== undefined && (!Array.isArray(s.due) || s.due.length !== routes.length ||
    !s.due.every(Number.isFinite) || !Number.isInteger(s.timetablePromo))) return;
  return s;
}
