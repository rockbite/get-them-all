import { parseAward, type Award } from './awards';

export const BUCKET_CAPACITY = 200;
export const SCORE_MAX_DIGITS = 200;
export const SCORE_PATTERN = '^(0|[1-9][0-9]{0,199})$';
const digits = new RegExp(SCORE_PATTERN);
export function parseScore(text: unknown): string {
  if (typeof text !== 'string' || !digits.test(text)) throw new Error('Invalid competition score');
  return text;
}
export function compareScores(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

interface Membership {
  occurrenceId: string;
  bucketId: string;
  serverTime: string;
}
interface PlayerStanding {
  place: number;
  slot: number;
  displayName: string;
  avatarSeed: number;
  avatar?: string;
  country?: string;
  score: string;
}
export interface JoinResponse extends Membership, PlayerStanding {
  created: boolean;
  joinedAt: string;
  endsAt: string;
  bucketSize: number;
  capacity: number;
}
export interface ScoreResponse extends Membership {
  result: 'accepted' | 'unchanged';
  score: string;
  scoreAcceptedAt: string | null;
  place: number;
  bucketSize: number;
  vestedAwards: readonly Award[];
}
export interface StandingEntry extends PlayerStanding {
  self: boolean;
}
export interface StandingsResponse extends Membership {
  phase: 'live' | 'closing' | 'final';
  revision: number;
  bucketSize: number;
  capacity: number;
  endsAt: string;
  self: PlayerStanding & { introduced?: boolean; scoreAcceptedAt: string | null };
  entries: StandingEntry[];
}

function record(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Expected competition object');
  return v as Record<string, unknown>;
}
function string(v: unknown) {
  if (typeof v !== 'string' || !v.length) throw new Error('Expected string');
  return v;
}
function date(v: unknown) {
  const s = string(v);
  if (!Number.isFinite(Date.parse(s))) throw new Error('Invalid date');
  return s;
}
function integer(v: unknown, min = 1) {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min) throw new Error('Invalid integer');
  return v;
}
function bool(v: unknown) {
  if (typeof v !== 'boolean') throw new Error('Expected boolean');
  return v;
}
function base(o: Record<string, unknown>) {
  return {
    occurrenceId: string(o.occurrenceId),
    bucketId: string(o.bucketId),
    serverTime: date(o.serverTime),
  };
}
function standing(o: Record<string, unknown>) {
  return {
    place: integer(o.place),
    slot: integer(o.slot),
    displayName: string(o.displayName),
    ...(o.avatar === undefined ? {} : { avatar: string(o.avatar) }),
    ...(typeof o.country === 'string' ? {country:o.country} : {}),
    avatarSeed: integer(o.avatarSeed, 0),
    score: parseScore(o.score),
  };
}
export function parseJoinResponse(v: unknown): JoinResponse {
  const o = record(v);
  return {
    ...base(o),
    ...standing(o),
    created: bool(o.created),
    joinedAt: date(o.joinedAt),
    endsAt: date(o.endsAt),
    bucketSize: integer(o.bucketSize),
    capacity: integer(o.capacity),
  };
}
export function parseScoreResponse(v: unknown): ScoreResponse {
  const o = record(v);
  if ((o.result !== 'accepted' && o.result !== 'unchanged') || !Array.isArray(o.vestedAwards))
    throw new Error('Invalid score response');
  return {
    ...base(o),
    result: o.result,
    score: parseScore(o.score),
    scoreAcceptedAt: o.scoreAcceptedAt === null ? null : date(o.scoreAcceptedAt),
    place: integer(o.place),
    bucketSize: integer(o.bucketSize),
    vestedAwards: o.vestedAwards.map((a) => parseAward(a)),
  };
}
export function parseStandingsResponse(v: unknown): StandingsResponse {
  const o = record(v),
    self = record(o.self);
  if ((o.phase !== 'live' && o.phase !== 'closing' && o.phase !== 'final') || !Array.isArray(o.entries))
    throw new Error('Invalid standings response');
  return {
    ...base(o),
    phase: o.phase,
    revision: integer(o.revision, 0),
    bucketSize: integer(o.bucketSize),
    capacity: integer(o.capacity),
    endsAt: date(o.endsAt),
    self: {
      ...standing(self),
      ...(self.introduced === undefined ? {} : { introduced: bool(self.introduced) }),
      scoreAcceptedAt: self.scoreAcceptedAt === null ? null : date(self.scoreAcceptedAt),
    },
    entries: o.entries.map((entry) => {
      const e = record(entry);
      return { ...standing(e), self: bool(e.self) };
    }),
  };
}
