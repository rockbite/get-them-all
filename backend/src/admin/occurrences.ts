import type { Pool, PoolClient } from 'pg';
import { transaction } from '../platform/db.js';
import type { ServiceContext } from '../module.js';
import type { ContentAddress } from '../content/repo.js';

import { skinDefaults, offerToRun } from '../calendar/playableSkinDefaults.js';

type Address = ContentAddress;
type AdminContext = Pick<ServiceContext, 'db' | 'clock' | 'config' | 'content'>;
export type Form = Record<string, string>;
export type Action = 'edit' | 'schedule' | 'stop' | 'cancel' | 'duplicate';
export interface Occurrence {
  id: string;
  state: string;
  revision: number;
  starts_at: Date;
  ends_at: Date;
  skin_id: string;
  skin_version: number;
  balance_id: string;
  balance_version: number;
  reward_pack_id: string;
  reward_pack_version: number;
  min_client_version: string | null;
  note: string;
  finalize_error: string | null;
  weekly_source?: string | null;
  rotation_id?: string | null;
}
export class AdminError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
  }
}
function requireThat(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new AdminError(message, status);
}
export function address(value: string | undefined): Address {
  const match = /^([a-z0-9]+(?:-[a-z0-9]+)*)@([1-9]\d{0,8})$/.exec(value ?? '');
  requireThat(match, 'Choose a published content version.');
  return { id: match[1]!, version: Number(match[2]) };
}
export function instant(value: string | undefined) {
  requireThat(
    value && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value),
    'Enter a UTC instant ending in Z.'
  );
  const date = new Date(value);
  requireThat(
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === value.slice(0, 19),
    'Invalid date.'
  );
  return date;
}
export function fields(row: Occurrence): Form {
  return {
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    skin: row.skin_id + '@' + row.skin_version,
    balance: row.balance_id + '@' + row.balance_version,
    rewardPack: row.reward_pack_id + '@' + row.reward_pack_version,
    minClientVersion: row.min_client_version ?? '',
    note: row.note,
  };
}
export function phase(row: Occurrence, now: Date) {
  if (row.state !== 'scheduled' && row.state !== 'active') return row.state;
  if (now >= row.ends_at) return 'ended';
  return now >= row.starts_at ? 'active' : 'upcoming';
}
export const parts = (f: Form): [Address, Address, Address] => [
  address(f.skin),
  address(f.balance),
  address(f.rewardPack),
];
export interface Check {
  label: string;
  errors: string[];
}
export async function contentChecks(ctx: Pick<AdminContext, 'content'>, db: Pool | PoolClient, f: Form): Promise<Check[]> {
  const refs = parts(f);
  const kinds = ['skin', 'balance', 'reward-pack'];
  const missing: string[] = [];
  for (const [i, ref] of refs.entries()) {
    const result = await db.query('SELECT 1 FROM content_versions WHERE kind=$1 AND id=$2 AND version=$3', [
      kinds[i],
      ref.id,
      ref.version,
    ]);
    if (!result.rowCount) missing.push('Missing ' + kinds[i] + ' ' + ref.id + '@' + ref.version);
  }
  const issues = missing.length
    ? ['Select three published versions to validate.']
    : (await ctx.content.validate(...refs)).map((i) => [i.rule, i.part, i.path, i.message].join(' · '));
  return [
    { label: 'Published versions', errors: missing },
    { label: 'Content validation', errors: issues },
  ];
}
export async function checklist(
  ctx: AdminContext,
  db: Pool | PoolClient,
  f: Form,
  id: string,
  now: Date
): Promise<Check[]> {
  const start = instant(f.startsAt),
    end = instant(f.endsAt);
  const duration = (end.getTime() - start.getTime()) / 1000;
  const overlaps = await db.query(
    "SELECT id FROM occurrences WHERE id <> $1 AND state IN ('scheduled','active','ended','finalized') AND starts_at < $3 AND ends_at > $2",
    [id, start, end]
  );
  const checks = await contentChecks(ctx, db, f);
  const [base, balance, rewards] = parts(f);
  const defaults = checks.some(check => check.errors.length) ? [] : await skinDefaults(db, base.id);
  const packageErrors: string[] = [];
  for (const offer of defaults) {
    if (base.version === offer.skin_version) {
      packageErrors.push('Choose the classic base skin. Compatible clients receive the alternate package automatically.');
    } else {
      const issues = await ctx.content.validate({id:base.id, version:offer.skin_version}, balance, rewards);
      packageErrors.push(...issues.map(i => base.id + '@' + offer.skin_version + ' · ' + i.message));
    }
  }
  return [
    ...checks,
    {
      label: 'Start lead time',
      errors:
        start.getTime() >= now.getTime() + ctx.config.minLeadS * 1000 ? [] : ['The start is too early.'],
    },
    {
      label: 'Duration',
      errors:
        duration >= ctx.config.minDurationS && duration <= 30 * 86400
          ? []
          : ['Duration must be between ' + ctx.config.minDurationS + ' seconds and 30 days.'],
    },
    { label: 'Exclusive calendar window', errors: overlaps.rows.map((r) => 'Overlaps ' + r.id) },
    ...(defaults.length ? [{ label: 'Compatible packages', errors: packageErrors }] : []),
  ];
}
function enforce(checks: Check[]) {
  const messages = checks.flatMap((c) => c.errors);
  requireThat(!messages.length, messages.join('\n'), 422);
}
export function calendarTransaction<T>(ctx: Pick<AdminContext, 'db'>, run: (db: PoolClient) => Promise<T>) {
  return transaction(ctx.db, async (db) => {
    // Operator writes are infrequent. Serialize them so overlap errors name the conflicting occurrence.
    await db.query('SELECT pg_advisory_xact_lock(68489010)');
    return run(db);
  });
}
async function history(db: PoolClient, id: string, kind: string, actor: string, reason: string, now: Date) {
  await db.query(
    `INSERT INTO occurrence_revisions(occurrence_id,revision,kind,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,min_client_version,actor,reason,created_at,note)
    SELECT id,revision,$2,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,min_client_version,$3,$4,$5,note FROM occurrences WHERE id=$1`,
    [id, kind, actor, reason, now]
  );
}
function values(f: Form) {
  const start = instant(f.startsAt),
    end = instant(f.endsAt);
  requireThat(end > start, 'The end must follow the start.');
  requireThat(
    !f.minClientVersion || /^\d+\.\d{1,3}\.\d{1,3}$/.test(f.minClientVersion),
    'Enter a major.minor.patch client version.'
  );
  const [s, b, r] = parts(f);
  return [
    start,
    end,
    s.id,
    s.version,
    b.id,
    b.version,
    r.id,
    r.version,
    f.minClientVersion || null,
    f.note || '',
  ];
}
export async function insertDraft(ctx: Pick<AdminContext, 'content'>, db: PoolClient, f: Form, actor: string, now: Date) {
  enforce(await contentChecks(ctx, db, f));
  const seq = await db.query("SELECT nextval('occurrence_seq') AS value");
  const id = 'occ-' + String(seq.rows[0].value).padStart(4, '0');
  await db.query(
    `INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,min_client_version,note,created_at,updated_at)
    VALUES ($1,'draft',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)`,
    [id, ...values(f), now]
  );
  await history(db, id, 'create', actor, f.reason || '', now);
  return id;
}
export const weeklyIntervalMs = 7 * 86400000;
async function startWeekly(db: PoolClient, id: string, form: Form) {
  const start = Date.parse(form.startsAt), end = Date.parse(form.endsAt);
  if (end - start > weeklyIntervalMs) throw new AdminError('A weekly event must finish within seven days.');
  await db.query('INSERT INTO weekly_series(source_id,template,next_start) VALUES ($1,$2,$3)',
    [id, form, new Date(start + weeklyIntervalMs)]);
}

export async function publishDraft(db: PoolClient, id: string, actor: string, now: Date, weeklySource: string | null,
  reason = '', offers?: Awaited<ReturnType<typeof skinDefaults>>, rotationId: string | null = null) {
  const {rows:[run]} = await db.query(
    "UPDATE occurrences SET state='scheduled',weekly_source=$2,rotation_id=$3,updated_at=$4,revision=revision+1 WHERE id=$1 RETURNING skin_id",
    [id, weeklySource, rotationId, now]);
  for (const offer of offers ?? await skinDefaults(db, run.skin_id)) await offerToRun(db, id, offer);
  await history(db, id, 'schedule', actor, reason, now);
}
export const createDraft = (ctx: AdminContext, input: Form, actor: string) =>
  calendarTransaction(ctx, (db) => insertDraft(ctx, db, input, actor, ctx.clock.now()));

export async function mutateOccurrence(
  ctx: AdminContext,
  id: string,
  action: Action,
  input: Form,
  actor: string
) {
  return calendarTransaction(ctx, async (db) => {
    const row: Occurrence | undefined = (
      await db.query('SELECT * FROM occurrences WHERE id=$1 FOR UPDATE', [id])
    ).rows[0];
    requireThat(row, 'Occurrence not found.', 404);
    requireThat(
      input.revision === String(row.revision),
      'This occurrence changed. Reload and try again.',
      409
    );
    const now = ctx.clock.now();
    const state = phase(row, now);
    const original = fields(row);
    if (action === 'duplicate') {
      const start = new Date(now.getTime() + ctx.config.minLeadS * 1000);
      const end = new Date(start.getTime() + row.ends_at.getTime() - row.starts_at.getTime());
      return insertDraft(
        ctx,
        db,
        { ...original, startsAt: start.toISOString(), endsAt: end.toISOString() },
        actor,
        now
      );
    }
    let nextState = row.state;
    const f = { ...original };
    if (action === 'edit') {
      const allowed =
        state === 'draft'
          ? Object.keys(original)
          : state === 'upcoming'
          ? ['startsAt', 'endsAt', 'minClientVersion', 'note']
          : state === 'active'
          ? ['endsAt', 'note']
          : ['note'];
      for (const key of Object.keys(original)) {
        if (input[key] === undefined || input[key] === original[key]) continue;
        requireThat(allowed.includes(key), 'Cannot change ' + key + ' while ' + state + '.', 409);
        f[key] = input[key]!;
      }
      if (state === 'draft') enforce(await contentChecks(ctx, db, f));
      if (state === 'upcoming' && (f.startsAt !== original.startsAt || f.endsAt !== original.endsAt))
        enforce(await checklist(ctx, db, f, id, now));
      if (state === 'active' && f.endsAt !== original.endsAt) {
        requireThat(
          instant(f.endsAt).getTime() >= now.getTime() + ctx.config.endChangeNoticeS * 1000,
          'The new end is inside the minimum notice period.'
        );
        enforce((await checklist(ctx, db, f, id, now)).slice(3));
      }
    } else if (action === 'schedule') {
      requireThat(state === 'draft', 'Only a draft can be scheduled.', 409);
      enforce(await checklist(ctx, db, f, id, now));
      const repeat = input.repeat === 'weekly';
      if (repeat) await startWeekly(db, id, f);
      await publishDraft(db, id, actor, now, repeat ? id : null, input.reason);
      return id;
    } else if (action === 'cancel') {
      requireThat(
        state === 'draft' || state === 'upcoming',
        'Only drafts and upcoming occurrences can be cancelled.',
        409
      );
      nextState = 'cancelled';
    } else {
      requireThat(
        state === 'active' && input.confirm === id,
        'Stop requires an active occurrence and its exact ID.',
        409
      );
      f.endsAt = now.toISOString();
      nextState = 'ended';
    }
    await db.query(
      `UPDATE occurrences SET starts_at=$2,ends_at=$3,skin_id=$4,skin_version=$5,balance_id=$6,balance_version=$7,reward_pack_id=$8,reward_pack_version=$9,min_client_version=$10,note=$11,state=$12,updated_at=$13,revision=revision+1,ended_at=CASE WHEN $14='stop' THEN $13 ELSE ended_at END WHERE id=$1`,
      [id, ...values(f), nextState, now, action]
    );
    await history(db, id, action, actor, input.reason || '', now);
    return id;
  });
}
