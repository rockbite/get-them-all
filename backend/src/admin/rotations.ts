import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import type { ServiceContext } from '../module';
import { skinDefaults } from '../calendar/playableSkinDefaults';
import { access } from './permissions';
import { session } from './sessions';
import {
  AdminError,
  address,
  calendarTransaction,
  checklist,
  contentChecks,
  insertDraft,
  instant,
  parts,
  publishDraft,
  type Form,
  type Occurrence,
} from './occurrences';
import type { Version } from './views/calendar';
import {
  rotationDetailPage,
  rotationNewPage,
  rotationsListPage,
  rotationsPanel,
} from './views/rotations';

export const rotationHorizonDays = 14;
export const rotationHorizonMs = rotationHorizonDays * 86400000;
export const defaultDurationSeconds = 72 * 3600;
export const maxRotationEntries = 64;
export const maxEntryDurationSeconds = 30 * 86400;
export const maxGapSeconds = 30 * 86400;
const maxMaterializePerPass = 64;

export interface RotationEntry {
  skin: string;
  balance: string;
  rewardPack: string;
  durationSeconds: number;
  gapSeconds: number;
  minClientVersion: string;
  note: string;
}

export interface EventRotation {
  id: string;
  name: string;
  entries: RotationEntry[];
  next_start: Date;
  next_index: number;
  paused: boolean;
  issue: string;
  revision: number;
  created_at: Date;
  updated_at: Date;
}

export interface ProjectedRun {
  step: number;
  cycle: number;
  entry: RotationEntry;
  startsAt: Date;
  endsAt: Date;
}

export interface RotationInput {
  name: string;
  nextStart: string;
  nextIndex: number;
  entries: RotationEntry[];
  paused?: boolean;
}

type RotationContext = Pick<ServiceContext, 'db' | 'clock' | 'config' | 'content'>;

export function projectRotation(
  entries: readonly RotationEntry[],
  nextStart: Date,
  nextIndex: number,
  count: number,
): ProjectedRun[] {
  if (!entries.length || count <= 0) return [];
  const runs: ProjectedRun[] = [];
  let cursor = nextStart.getTime();
  let index = ((nextIndex % entries.length) + entries.length) % entries.length;
  let cycle = 1;
  for (let i = 0; i < count; i++) {
    const entry = entries[index]!;
    const startsAt = new Date(cursor);
    const endsAt = new Date(cursor + entry.durationSeconds * 1000);
    runs.push({ step: index, cycle, entry, startsAt, endsAt });
    cursor = endsAt.getTime() + entry.gapSeconds * 1000;
    index += 1;
    if (index >= entries.length) {
      index = 0;
      cycle += 1;
    }
  }
  return runs;
}

export function parseRotationEntries(raw: unknown, minDurationS: number): RotationEntry[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new AdminError('Invalid rotation entries JSON.');
    }
  }
  if (!Array.isArray(parsed) || !parsed.length) {
    throw new AdminError('Add at least one event to the rotation.');
  }
  if (parsed.length > maxRotationEntries) {
    throw new AdminError(`A rotation can hold at most ${maxRotationEntries} events.`);
  }
  return parsed.map((item, idx) => {
    const label = `Step ${idx + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new AdminError(`${label}: expected an event object.`);
    }
    const row = item as Record<string, unknown>;
    const skin = typeof row.skin === 'string' ? row.skin.trim() : '';
    const balance = typeof row.balance === 'string' ? row.balance.trim() : '';
    const rewardPack = typeof row.rewardPack === 'string' ? row.rewardPack.trim() : '';
    try {
      address(skin);
      address(balance);
      address(rewardPack);
    } catch (err) {
      throw new AdminError(`${label}: ${(err as Error).message}`);
    }
    const durationSeconds = Number(row.durationSeconds);
    if (
      !Number.isSafeInteger(durationSeconds) ||
      durationSeconds < minDurationS ||
      durationSeconds > maxEntryDurationSeconds
    ) {
      throw new AdminError(
        `${label}: duration must be between ${minDurationS} seconds and 30 days.`,
      );
    }
    const gapSeconds = row.gapSeconds === undefined ? 0 : Number(row.gapSeconds);
    if (!Number.isSafeInteger(gapSeconds) || gapSeconds < 0 || gapSeconds > maxGapSeconds) {
      throw new AdminError(`${label}: gap must be between 0 seconds and 30 days.`);
    }
    const minClientVersion =
      typeof row.minClientVersion === 'string' ? row.minClientVersion.trim() : '';
    if (minClientVersion && !/^\d+\.\d{1,3}\.\d{1,3}$/.test(minClientVersion)) {
      throw new AdminError(`${label}: enter a major.minor.patch client version.`);
    }
    const note = typeof row.note === 'string' ? row.note : '';
    if (note.length > 1000) {
      throw new AdminError(`${label}: note must be 1000 characters or fewer.`);
    }
    return { skin, balance, rewardPack, durationSeconds, gapSeconds, minClientVersion, note };
  });
}

function entryToForm(entry: RotationEntry, startsAt = '', endsAt = ''): Form {
  return {
    startsAt,
    endsAt,
    skin: entry.skin,
    balance: entry.balance,
    rewardPack: entry.rewardPack,
    minClientVersion: entry.minClientVersion,
    note: entry.note,
  };
}

export async function validateRotationEntries(
  ctx: Pick<RotationContext, 'content'>,
  db: Pool | PoolClient,
  entries: readonly RotationEntry[],
) {
  const errors: string[] = [];
  for (const [idx, entry] of entries.entries()) {
    const prefix = `Step ${idx + 1} (${entry.skin}): `;
    const form = entryToForm(entry);
    const checks = await contentChecks(ctx, db, form);
    const contentErrors = checks.flatMap((c) => c.errors);
    if (contentErrors.length) {
      errors.push(...contentErrors.map((e) => prefix + e));
      continue;
    }
    const [base, balance, rewards] = parts(form);
    const defaults = await skinDefaults(db, base.id);
    for (const offer of defaults) {
      if (base.version === offer.skin_version) {
        errors.push(
          prefix +
            'Choose the classic base skin. Compatible clients receive the alternate package automatically.',
        );
      } else {
        const issues = await ctx.content.validate(
          { id: base.id, version: offer.skin_version },
          balance,
          rewards,
        );
        errors.push(...issues.map((i) => `${prefix}${base.id}@${offer.skin_version} · ${i.message}`));
      }
    }
  }
  if (errors.length) throw new AdminError(errors.join('\n'), 422);
}

export async function entriesFromOccurrences(db: Pool | PoolClient, occurrenceIds?: readonly string[]) {
  let rows: Occurrence[];
  if (occurrenceIds && occurrenceIds.length) {
    const unique = [...new Set(occurrenceIds)];
    const result = await db.query<Occurrence>(
      'SELECT * FROM occurrences WHERE id = ANY($1::text[]) ORDER BY starts_at ASC, id ASC',
      [unique],
    );
    const found = new Set(result.rows.map((r) => r.id));
    const missing = unique.filter((id) => !found.has(id));
    if (missing.length) throw new AdminError('Occurrence not found: ' + missing.join(', '), 404);
    rows = result.rows;
  } else {
    rows = (
      await db.query<Occurrence>(
        "SELECT * FROM occurrences WHERE state NOT IN ('draft', 'cancelled') ORDER BY starts_at ASC, id ASC",
      )
    ).rows;
  }
  const entries: RotationEntry[] = rows.map((row, idx) => {
    const durationSeconds = Math.max(1, Math.round((+row.ends_at - +row.starts_at) / 1000));
    const next = rows[idx + 1];
    const gapSeconds = next ? Math.max(0, Math.round((+next.starts_at - +row.ends_at) / 1000)) : 0;
    return {
      skin: row.skin_id + '@' + row.skin_version,
      balance: row.balance_id + '@' + row.balance_version,
      rewardPack: row.reward_pack_id + '@' + row.reward_pack_version,
      durationSeconds,
      gapSeconds,
      minClientVersion: row.min_client_version ?? '',
      note: row.note,
    };
  });
  return {
    entries,
    nextStart: rows.length ? rows.at(-1)!.ends_at : null,
    sourceIds: rows.map((r) => r.id),
  };
}

function parseRotationMeta(
  nameRaw: string | undefined,
  nextStartRaw: string | undefined,
  nextIndexRaw: string | number | undefined,
  entriesLength: number,
) {
  const name = (nameRaw ?? '').trim();
  if (!name || name.length > 120) {
    throw new AdminError('Enter a rotation name between 1 and 120 characters.');
  }
  const nextStart = instant(nextStartRaw);
  const nextIndex = nextIndexRaw === undefined || nextIndexRaw === '' ? 0 : Number(nextIndexRaw);
  if (!Number.isSafeInteger(nextIndex) || nextIndex < 0 || nextIndex >= entriesLength) {
    throw new AdminError(`Next step must be between 1 and ${entriesLength}.`);
  }
  return { name, nextStart, nextIndex };
}

export async function createRotation(ctx: RotationContext, input: RotationInput) {
  const entries = parseRotationEntries(input.entries, ctx.config.minDurationS);
  const { name, nextStart, nextIndex } = parseRotationMeta(
    input.name,
    input.nextStart,
    input.nextIndex,
    entries.length,
  );
  return calendarTransaction(ctx, async (db) => {
    await validateRotationEntries(ctx, db, entries);
    const now = ctx.clock.now();
    const seq = await db.query("SELECT nextval('event_rotation_seq') AS value");
    const id = 'rot-' + String(seq.rows[0].value).padStart(4, '0');
    await db.query(
      `INSERT INTO event_rotations(id, name, entries, next_start, next_index, paused, created_at, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $7)`,
      [id, name, JSON.stringify(entries), nextStart, nextIndex, Boolean(input.paused), now],
    );
    return id;
  });
}

export async function updateRotation(
  ctx: RotationContext,
  id: string,
  revision: string,
  input: RotationInput,
) {
  const entries = parseRotationEntries(input.entries, ctx.config.minDurationS);
  const { name, nextStart, nextIndex } = parseRotationMeta(
    input.name,
    input.nextStart,
    input.nextIndex,
    entries.length,
  );
  return calendarTransaction(ctx, async (db) => {
    const row = (await db.query<EventRotation>('SELECT * FROM event_rotations WHERE id=$1 FOR UPDATE', [id]))
      .rows[0];
    if (!row) throw new AdminError('Rotation not found.', 404);
    if (String(row.revision) !== revision) {
      throw new AdminError('This rotation changed. Reload and try again.', 409);
    }
    await validateRotationEntries(ctx, db, entries);
    const now = ctx.clock.now();
    await db.query(
      `UPDATE event_rotations
          SET name=$2, entries=$3::jsonb, next_start=$4, next_index=$5, issue='',
              revision=revision+1, updated_at=$6
        WHERE id=$1`,
      [id, name, JSON.stringify(entries), nextStart, nextIndex, now],
    );
  });
}

export async function toggleRotation(
  ctx: Pick<RotationContext, 'db' | 'clock'>,
  id: string,
  revision: string,
  action: 'pause' | 'resume',
) {
  return calendarTransaction(ctx, async (db) => {
    const updated = await db.query(
      `UPDATE event_rotations
          SET paused=$2, issue='', revision=revision+1, updated_at=$4
        WHERE id=$1 AND revision::text=$3 AND paused<>$2`,
      [id, action === 'pause', revision, ctx.clock.now()],
    );
    if (!updated.rowCount) {
      throw new AdminError('This rotation changed. Refresh and try again.', 409);
    }
  });
}

export async function materializeRotations(ctx: RotationContext) {
  const now = ctx.clock.now();
  const earliest = +now + ctx.config.minLeadS * 1000;
  const horizon = new Date(earliest + rotationHorizonMs);
  const due = await ctx.db.query<{ id: string }>(
    'SELECT id FROM event_rotations WHERE NOT paused AND next_start <= $1 ORDER BY next_start, id',
    [horizon],
  );
  for (const { id } of due.rows) {
    await calendarTransaction(ctx, async (db) => {
      const rotation = (
        await db.query<EventRotation>('SELECT * FROM event_rotations WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      if (!rotation || rotation.paused || rotation.next_start > horizon) return;
      const entries = rotation.entries;
      if (!entries.length) return;
      let index = rotation.next_index % entries.length;
      let start = +rotation.next_start;
      // After downtime or a long pause, advance without backfilling past slots while keeping the UTC anchor and step order.
      if (start < earliest) {
        const entry = entries[index]!;
        const stepMs = (entry.durationSeconds + entry.gapSeconds) * 1000;
        const strideMs = Math.min(86400000, stepMs);
        start += Math.ceil((earliest - start) / strideMs) * strideMs;
      }
      let issue = '';
      let created = 0;
      while (start <= +horizon && created < maxMaterializePerPass) {
        const entry = entries[index]!;
        const end = start + entry.durationSeconds * 1000;
        const form = entryToForm(entry, new Date(start).toISOString(), new Date(end).toISOString());
        const checks = await checklist(ctx, db, form, '', now);
        issue = checks.flatMap((check) => check.errors).join('\n');
        if (issue) break;
        const actor = 'rotation:' + id;
        const occId = await insertDraft(ctx, db, form, actor, now);
        await publishDraft(db, occId, actor, now, null, '', undefined, id);
        start = end + entry.gapSeconds * 1000;
        index = (index + 1) % entries.length;
        created += 1;
      }
      await db.query(
        `UPDATE event_rotations
            SET next_start=$2, next_index=$3, paused=$4, issue=$5, revision=revision+1, updated_at=$6
          WHERE id=$1`,
        [id, new Date(start), index, Boolean(issue), issue, now],
      );
    });
  }
}

export { rotationsPanel };

export function registerRotationAdmin(
  admin: FastifyInstance,
  ctx: ServiceContext,
  body: (req: FastifyRequest) => Form,
  versions: () => Promise<Version[]>,
) {
  const readRotation = async (id: string) => {
    const row = (await ctx.db.query<EventRotation>('SELECT * FROM event_rotations WHERE id=$1', [id]))
      .rows[0];
    if (!row) throw new AdminError('Rotation not found.', 404);
    return row;
  };

  admin.get('/admin/rotations', access('events.manage'), async (req, reply) => {
    const rotations = (
      await ctx.db.query<EventRotation>('SELECT * FROM event_rotations ORDER BY paused, next_start, id')
    ).rows;
    return reply
      .type('text/html')
      .send(rotationsListPage(rotations, session(req).csrf_token, ctx.clock.now()));
  });

  admin.get('/admin/rotations/new', access('events.manage'), async (req, reply) => {
    const query = req.query as Record<string, string | string[] | undefined>;
    const [allVersions, existingRows] = await Promise.all([
      versions(),
      ctx.db.query<Occurrence>(
        "SELECT * FROM occurrences WHERE state NOT IN ('draft', 'cancelled') ORDER BY starts_at ASC, id ASC",
      ),
    ]);
    let seedEntries: RotationEntry[] = [];
    let seedNextStart = new Date(
      Math.ceil((+ctx.clock.now() + Math.max(ctx.config.minLeadS, 60) * 1000) / 60000) * 60000,
    ).toISOString();
    let seedSelectedIds = existingRows.rows.map((r) => r.id);
    if (query.seed) {
      const requested =
        query.seed === 'all'
          ? undefined
          : Array.isArray(query.occ)
            ? query.occ
            : query.occ
              ? [query.occ]
              : [];
      const seeded = await entriesFromOccurrences(ctx.db, requested);
      seedEntries = seeded.entries;
      seedSelectedIds = seeded.sourceIds;
      if (seeded.nextStart) seedNextStart = seeded.nextStart.toISOString();
    }
    return reply.type('text/html').send(
      rotationNewPage({
        versions: allVersions,
        csrf: session(req).csrf_token,
        now: ctx.clock.now(),
        minDurationS: ctx.config.minDurationS,
        existingOccurrences: existingRows.rows,
        selectedOccurrenceIds: seedSelectedIds,
        initialEntries: seedEntries,
        initialNextStart: seedNextStart,
      }),
    );
  });

  admin.post('/admin/rotations', access('events.manage'), async (req, reply) => {
    const f = body(req);
    const entries = parseRotationEntries(f.entries, ctx.config.minDurationS);
    const nextIndex = f.nextIndex === undefined || f.nextIndex === '' ? 0 : Number(f.nextIndex) - 1;
    const id = await createRotation(ctx, {
      name: f.name ?? '',
      nextStart: f.nextStart ?? '',
      nextIndex,
      entries,
      paused: f.paused === '1',
    });
    return reply.code(303).redirect('/admin/rotations/' + id);
  });

  admin.get('/admin/rotations/:id', access('events.manage'), async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const [rotation, allVersions, generated] = await Promise.all([
      readRotation(id),
      versions(),
      ctx.db.query<Occurrence>(
        'SELECT * FROM occurrences WHERE rotation_id=$1 ORDER BY starts_at DESC, id DESC LIMIT 30',
        [id],
      ),
    ]);
    const projected = projectRotation(
      rotation.entries,
      rotation.next_start,
      rotation.next_index,
      Math.max(rotation.entries.length + 1, 10),
    );
    return reply.type('text/html').send(
      rotationDetailPage({
        rotation,
        versions: allVersions,
        projected,
        occurrences: generated.rows,
        csrf: session(req).csrf_token,
        now: ctx.clock.now(),
        minDurationS: ctx.config.minDurationS,
      }),
    );
  });

  admin.post('/admin/rotations/:id/save', access('events.manage'), async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const f = body(req);
    const entries = parseRotationEntries(f.entries, ctx.config.minDurationS);
    const nextIndex = f.nextIndex === undefined || f.nextIndex === '' ? 0 : Number(f.nextIndex) - 1;
    await updateRotation(ctx, id, f.revision ?? '', {
      name: f.name ?? '',
      nextStart: f.nextStart ?? '',
      nextIndex,
      entries,
    });
    return reply.code(303).redirect('/admin/rotations/' + id);
  });

  admin.post('/admin/rotations/:id/toggle', access('events.manage'), async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const f = body(req);
    if (f.action !== 'pause' && f.action !== 'resume') {
      throw new AdminError('Unknown rotation action.');
    }
    await toggleRotation(ctx, id, f.revision ?? '', f.action);
    const returnTo = f.returnTo === '/admin' || f.returnTo === '/admin/rotations' ? f.returnTo : '/admin/rotations/' + id;
    return reply.code(303).redirect(returnTo);
  });
}
