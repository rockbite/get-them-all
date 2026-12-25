import { skinHeadingSchema, type SkinHeading } from '../content/skinCopy';

export interface ContentRef {
  id: string;
  version: number;
  sha256: string;
  bytes: number;
}
export interface OccurrenceDescriptor {
  heading?: SkinHeading;
  /** Optional compatible behavior and art offered by the calendar. All variants share balance and rewards. */
  playableSkin?: ContentRef;
  id: string;
  revision: number;
  startsAt: string;
  endsAt: string;
  skin: ContentRef;
  balance: ContentRef;
  rewardPack: ContentRef;
  minClientVersion: string | null;
}
export type Eligibility =
  | { eligible: true; reason: null }
  | { eligible: false; reason: 'client_update_required' };
export interface CalendarSlot {
  occurrence: OccurrenceDescriptor;
  eligibility: Eligibility;
  joined: boolean;
}
export interface FinishedAward {
  id: string;
  occurrenceId: string;
  expiresAt: string;
}
export interface CalendarResponse {
  serverTime: string;
  refreshAfterSeconds: number;
  active: CalendarSlot | null;
  next: CalendarSlot | null;
  previous: { occurrence: OccurrenceDescriptor; finalized: boolean } | null;
  awards: { outstanding: number; finished?: FinishedAward[] };
}
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('Expected calendar object');
  return v as Record<string, unknown>;
}
function match(v: unknown, pattern: RegExp): string {
  if (typeof v !== 'string' || !pattern.test(v)) throw Error('Invalid calendar string');
  return v;
}
function integer(v: unknown, min: number): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min) throw Error('Invalid calendar integer');
  return v;
}
function bool(v: unknown): boolean {
  if (typeof v !== 'boolean') throw Error('Invalid calendar boolean');
  return v;
}
function instant(v: unknown) {
  const s = match(v, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  if (new Date(s).toISOString() !== s) throw Error('Invalid calendar instant');
  return s;
}
export function parseContentRef(v: unknown): ContentRef {
  const r = object(v);
  return {
    id: match(r.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    version: integer(r.version, 1),
    sha256: match(r.sha256, /^[0-9a-f]{64}$/),
    bytes: integer(r.bytes, 1),
  };
}
function optionalPlayableSkin(value: unknown): { playableSkin?: ContentRef } {
  if (value == null) return {};
  try { return { playableSkin: parseContentRef(value) }; }
  catch { return {}; } // A broken optional offer must leave the scheduled event playable.
}

export function parseOccurrence(v: unknown): OccurrenceDescriptor {
  const r = object(v),
    startsAt = instant(r.startsAt),
    endsAt = instant(r.endsAt);
  if (startsAt >= endsAt) throw Error('Invalid occurrence window');
  return {
    ...(r.heading === undefined ? {} : { heading: skinHeadingSchema.parse(r.heading) }),
    id: match(r.id, /^occ-\d{4,}$/),
    revision: integer(r.revision, 1),
    startsAt,
    endsAt,
    skin: parseContentRef(r.skin),
    ...optionalPlayableSkin(r.playableSkin),
    balance: parseContentRef(r.balance),
    rewardPack: parseContentRef(r.rewardPack),
    minClientVersion: r.minClientVersion === null ? null : match(r.minClientVersion, /^\d+\.\d+\.\d+$/),
  };
}
function slot(v: unknown): CalendarSlot | null {
  if (v === null) return null;
  const r = object(v),
    e = object(r.eligibility);
  let eligibility: Eligibility;
  if (e.eligible === true && e.reason === null) eligibility = { eligible: true, reason: null };
  else if (e.eligible === false && e.reason === 'client_update_required')
    eligibility = { eligible: false, reason: 'client_update_required' };
  else throw Error('Invalid calendar eligibility');
  return { occurrence: parseOccurrence(r.occurrence), eligibility, joined: bool(r.joined) };
}
function finishedAwards(value: unknown): FinishedAward[] {
  if (!Array.isArray(value)) throw Error('Invalid finished awards');
  return value.map(item => {
    const row = object(item);
    return { id: match(row.id, /^.{1,240}$/), occurrenceId: match(row.occurrenceId, /^occ-\d{4,}$/), expiresAt: instant(row.expiresAt) };
  });
}
export function parseCalendar(v: unknown): CalendarResponse {
  const r = object(v),
    p = r.previous === null ? null : object(r.previous), awards = object(r.awards);
  return {
    serverTime: instant(r.serverTime),
    refreshAfterSeconds: integer(r.refreshAfterSeconds, 1),
    active: slot(r.active),
    next: slot(r.next),
    previous: p && { occurrence: parseOccurrence(p.occurrence), finalized: bool(p.finalized) },
    awards: { outstanding: integer(awards.outstanding, 0),
      ...(awards.finished !== undefined && { finished: finishedAwards(awards.finished) }) },
  };
}
