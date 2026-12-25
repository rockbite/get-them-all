import type { PoolClient } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Queryable, ServiceContext } from '../../module';
import { transaction } from '../../platform/db';
import { AdminError, type Form } from '../../admin/occurrences';
import { deleteAccount, refreshBuckets, replaceCampaign } from '../accountOperations';
import { campaignPreview, campaignScope, resetSave, restoreCampaign } from './reset';
import { prepareCopy } from './copy';
import { readSave, type Save } from './save';
import { editSave } from './editor';
import { changes, hash, restore, scope, type Change } from './undo';

export const retentionMs = 90 * 86400000;
const previewMs = 15 * 60000;
export type AccountOperation = 'reset' | 'delete';
export interface PlayerRow {
  id: string; public_profile: Save['profile'] | null; installation_id: string; client_version: string;
  generation: string; nickname: string | null; score: string | null; saved_score: string | null;
  linked: number; has_key: boolean; blocked: boolean;
  revision: number; reward_revision: number; saved_at: Date | null; backup: unknown;
}
export interface Request {
  copyFrom?: string;
  player: string;
  actor: string;
  reason: string;
  revision: number;
  operation?: AccountOperation;
  source?: string;
  values: Form;
  created: number;
}
const stale = () => new AdminError('Cloud save changed. Reload the player and preview the latest revision.', 409);

export async function playerRow(db: Queryable, id: string) {
  const { rows: [row] } = await db.query<PlayerRow>(
    `SELECT id, public_profile, installation_id, client_version, xmin::text AS generation, backup_revision AS revision, reward_revision, backup_time AS saved_at, backup,
      coalesce(public_profile->>'name',backup#>>'{profile,name}') AS nickname, blocked,
      cardinality(firebase_methods) AS linked, recovery_hash IS NOT NULL AS has_key,
      campaign_score AS score, campaign_rank_score(backup->'campaign') AS saved_score
     FROM players WHERE id=$1 AND deleted_at IS NULL`, [id]);
  if (!row) throw new AdminError('Player missing or permanently deleted.', 404);
  return row;
}

export function resetUnavailable(row: PlayerRow) {
  if (!row.backup || !row.saved_at) return 'No cloud save. Ask the player to sync first.';
  if (row.saved_score === null || row.saved_score !== row.score)
    return 'Cloud save is stale or incomplete. Ask the player to sync the latest campaign first.';
}

async function accountDetails(db: Queryable, player: string, row: PlayerRow) {
  const { rows: [data] } = await db.query(`SELECT
    (SELECT count(*)+1 FROM player_sessions WHERE player_id=$1) AS sessions,
    (SELECT count(*) FROM bucket_members WHERE player_id=$1) AS events,
    (SELECT count(*) FROM awards WHERE player_id=$1) AS awards,
    (SELECT count(*) FROM player_data_backups WHERE player_id=$1) AS backups,
    (SELECT remaining::text FROM legacy_ticket_players JOIN legacy_ticket_wallets USING(receipt_id)
      WHERE player_id=$1) AS tickets`, [player]);
  return [
    ['Profile', row.nickname ?? 'Unnamed'], ['Signed-in devices', data.sessions],
    ['Linked providers', String(row.linked)], ['Transfer key', row.has_key ? 'Active' : 'None'],
    ['Cloud save', row.backup ? 'Revision ' + row.revision : 'None'],
    ['Event entries / awards', data.events + ' / ' + data.awards],
    ['Legacy ad tickets', data.tickets ?? 'None'], ['Support backups', data.backups],
  ].map(([field, before]) => ({ field, before: String(before), after: field === 'Legacy ad tickets' ? 'Unlinked · prior debits retained' : 'Removed' }));
}

// Use the same order for reciprocal copies. The player locks also serialize moderation.
async function lockPlayers(tx: PoolClient, player: string, from?: string) {
  const ids = from ? [player, from] : [player];
  await tx.query('SELECT id FROM players WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE', [ids]);
}

interface Prepared {
  next: Save | null;
  requestHash: string;
  rows: Change[];
  fields?: object;
  later: number;
  expiry?: Date;
  comparison?: Awaited<ReturnType<typeof prepareCopy>>['comparison'];
  deadline?: number;
}

async function prepare(ctx: ServiceContext, db: PoolClient, row: PlayerRow, request: Request, now: Date): Promise<Prepared> {
  const { player, source, revision, values, created } = request;
  if (row.revision !== revision) throw stale();
  if (request.copyFrom) return prepareCopy(ctx, db, row, request, await playerRow(db, request.copyFrom));
  if (request.operation === 'delete') {
    const rows = await accountDetails(db, player, row);
    return { requestHash: hash({ request, row, rows }), rows, later: 0, next: null };
  }
  if (request.operation === 'reset') {
    const problem = resetUnavailable(row);
    if (problem) throw new AdminError(problem, 409);
    const current = readSave(row.backup, player);
    const next = resetSave(current, player, created);
    const details = await accountDetails(db, player, row);
    const rows = details.filter(r => r.field !== 'Cloud save' && r.field !== 'Support backups')
      .map(r => ({ ...r, after: r.before }));
    return { next, fields: campaignScope(next), later: 0, rows: [...campaignPreview(current, next), ...rows],
      requestHash: hash({ request, row, next, details }) };
  }
  const current = row.backup ? readSave(row.backup, player) : null;
  let next, expiry: Date | undefined, later = 0;
  if (source) {
    const { rows: [backup] } = await db.query(
      `SELECT b.snapshot,b.changed_fields,b.schema_version,b.expires_at,a.after_revision
       FROM player_data_backups b JOIN player_data_actions a ON a.id=b.action_id
       WHERE b.player_id=$1 AND b.action_id=$2 FOR SHARE OF b`, [player, source]);
    if (!backup || backup.expires_at <= now) throw new AdminError('Backup expired or unavailable. Restore is limited to 90 days.', 410);
    if (![1, 2].includes(backup.schema_version)) throw new AdminError('Unsupported backup version.');
    if (backup.changed_fields.copyVersion === 1)
      return prepareCopy(ctx, db, row, request, undefined, backup);
    if (!current) throw new AdminError('No current save to edit.');
    if (row.reward_revision > backup.after_revision)
      throw new AdminError('The player claimed a server reward after this action. Use a targeted edit to preserve the grant.', 409);
    expiry = backup.expires_at;
    later = revision - backup.after_revision;
    if (backup.schema_version === 2) {
      const prior = readSave(backup.snapshot, player);
      const next = restoreCampaign(current, prior, backup.changed_fields.replacement, player, created);
      return { next, fields: campaignScope(next), later, expiry, requestHash: hash({ request, current, next }),
        rows: campaignPreview(current, next) };
    }
    // A later support edit sets an absolute amount. Treating it as earned cash
    // could apply the same reversal twice, even with a fresh preview ID.
    if (later && backup.changed_fields.campaign.includes('cash')) {
      const conflict = await db.query(
        `SELECT 1 FROM player_data_actions a JOIN player_data_backups b ON b.action_id=a.id
         WHERE a.player_id=$1 AND a.after_revision>$2 AND b.changed_fields->'campaign' ? 'cash' LIMIT 1`,
        [player, backup.after_revision]);
      if (conflict.rowCount) throw new AdminError('A later support action changed cash. Review the latest action first.', 409);
    }
    next = restore(current, readSave(backup.snapshot, player), backup.changed_fields, player, created, later !== 0);
  } else {
    if (!current) throw new AdminError('No cloud save yet. Ask the player to sync first.');
    next = editSave(current, player, values, created);
  }
  const fields = scope(current, next);
  const requestHash = hash({ request, current, next });
  return { next, fields, later, expiry, requestHash, rows: changes(current, next, fields) };
}

export async function preview(ctx: ServiceContext, player: string, actor: string, form: Form,
  mode: 'edit' | 'copy' | 'restore' | AccountOperation) {
  const undo = mode === 'restore', copy = mode === 'copy';
  const operation = mode === 'reset' || mode === 'delete' ? mode : undefined;
  const { csrf, reason, revision, ...values } = form;
  if (!reason?.trim() || reason.length > 500) throw new AdminError('Give a reason of 1–500 characters.');
  if (!/^\d+$/.test(revision)) throw stale();
  if (operation && Object.keys(values).length) throw new AdminError('Unexpected account action fields.');
  if (undo && (Object.keys(values).length !== 1 || !/^[1-9]\d{0,17}$/.test(values.source)))
    throw new AdminError('Choose a backup from this player’s history.');
  if (copy && (Object.keys(values).length !== 1 || !/^p-[a-z0-9]{3,32}$/.test(values.copyFrom) || values.copyFrom === player))
    throw new AdminError('Enter a valid source ID different from the destination.');
  const now = ctx.clock.now(), id = randomUUID();
  const request: Request = { operation, player, actor, reason: reason.trim(), revision: Number(revision),
    copyFrom: copy ? values.copyFrom : undefined, source: undo ? values.source : undefined, values, created: +now };
  return transaction(ctx.db, async tx => {
    await tx.query("SET LOCAL lock_timeout = '2s'");
    // Lock through insertion so a concurrent deletion cannot leave a late preview.
    await lockPlayers(tx, player, request.copyFrom);
    const row = await playerRow(tx, player);
    const { requestHash, rows, later, comparison } = await prepare(ctx, tx, row, request, now);
    await tx.query('INSERT INTO player_data_previews(id,player_id,command,expires_at) VALUES($1,$2,$3,$4)',
      [id, player, JSON.stringify({ request, requestHash }), new Date(+now + previewMs)]);
    return { id, requestHash, rows, later, request, comparison, savedAt: row.saved_at, nickname: row.nickname };
  });
}

const confirmation = z.strictObject({
  destination: z.string().optional(), csrf: z.string().optional(), id: z.uuid(), requestHash: z.string().regex(/^[a-f0-9]{64}$/), confirm: z.literal('yes'),
});
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export async function confirm(ctx: ServiceContext, player: string, actor: string, form: Form, operation?: AccountOperation) {
  const schema = operation === 'delete' ? confirmation.extend({ exactId: z.literal(player), acknowledge: z.literal('yes') }) : confirmation;
  const input = schema.safeParse(form);
  if (!input.success) throw new AdminError(operation === 'delete'
    ? 'Enter the exact player ID and acknowledge permanent deletion.' : 'Explicitly confirm the preview.');
  const { id, requestHash, destination } = input.data;
  function requireDestination() {
    if (destination !== player) throw new AdminError('Type the exact destination ID to confirm.');
  }
  const result = await transaction(ctx.db, async tx => {
    await tx.query("SET LOCAL lock_timeout = '2s'");
    // A deletion retry must wait for the first transaction, even on a tombstone.
    const cached = await tx.query('SELECT command FROM player_data_previews WHERE id=$1 AND player_id=$2', [id, player]);
    const pending: { request: Request; requestHash: string } | undefined =
      cached.rowCount ? JSON.parse(cached.rows[0].command) : undefined;
    await lockPlayers(tx, player, pending?.request.copyFrom);
    const { rows: [done] } = await tx.query(
      'SELECT actor,player_id,operation,request_hash,after_revision FROM player_data_actions WHERE request_id=$1', [id]);
    const deleting = operation === 'delete';
    const owner = deleting ? digest(player) : player;
    const operator = deleting ? digest(actor) : actor;
    if (done) {
      if (done.player_id !== owner || done.actor !== operator || done.request_hash !== requestHash ||
          (operation ? done.operation !== operation : !['restore','edit','copy','restore copy'].includes(done.operation)))
        throw new AdminError('Request ID already used for a different correction.', 409);
      if (done.operation === 'copy' || done.operation === 'restore copy') requireDestination();
      return { revision: done.after_revision as number };
    }
    const row = await playerRow(tx, player);
    if (!pending) throw new AdminError('Preview expired. Preview again.', 409);
    const request = pending.request;
    if (request.operation !== operation || request.actor !== actor || request.player !== player || pending.requestHash !== requestHash)
      throw new AdminError('This preview belongs to a different operator, player or change.', 403);
    const now = ctx.clock.now();
    if (+now >= request.created + previewMs) throw new AdminError('Preview expired. Preview again.', 409);
    const result = await prepare(ctx, tx, row, request, now);
    if (result.comparison) requireDestination();
    if (result.requestHash !== requestHash) throw stale();
    if (deleting) {
      const buckets = await deleteAccount(tx, player, now);
      // The tombstone trigger erased every free-text reason, snapshot and command.
      const audit = await tx.query(`UPDATE player_data_actions SET request_id=$1,request_hash=$2,actor=$3
        WHERE player_id=$4 AND operation='delete'`, [id, requestHash, operator, owner]);
      if (audit.rowCount !== 1) throw new AdminError('Deletion audit unavailable.', 409);
      return { revision: row.revision, buckets };
    }
    if (!result.fields) throw new AdminError('Missing backup scope.', 409);
    if (result.expiry && ctx.clock.now() >= result.expiry) throw new AdminError('Backup expired before confirmation.', 410);
    const revision = row.revision + 1;
    await recordAction(tx, {
      id, requestHash, actor, player, source: request.source,
      copyFrom: request.copyFrom, copyRevision: result.comparison?.source?.revision,
      operation: operation ?? (request.copyFrom ? 'copy' : result.comparison ? 'restore copy' : request.source ? 'restore' : 'edit'),
      reason: request.reason, created: new Date(request.created), now, before: row.revision, after: revision,
      resultRef: player + '/' + revision,
    }, result.fields);
    if (!await replaceCampaign(tx, player, row.revision, result.next, now))
      throw new AdminError('Campaign ranking rejected this venue. No changes saved.', 409);
    if (result.deadline !== undefined && +ctx.clock.now() >= result.deadline)
      throw new AdminError('Event ended. Preview again.', 409);
    await tx.query('DELETE FROM player_data_previews WHERE id=$1', [id]);
    return { revision };
  });
  if (result.buckets) await refreshBuckets(ctx, result.buckets);
  return result.revision;
}

/** Shared audit and retention boundary. Caller owns the transaction and the locked player row. */
export async function recordAction(tx: PoolClient, action: {
  id: string; requestHash: string; player: string; actor: string; source?: string; operation: string;
  copyFrom?: string; copyRevision?: number;
  reason: string; created: Date; now: Date; before: number; after: number; resultRef: string;
}, changedFields: object) {
  const { id, requestHash, player, actor, source, operation, reason, created, now, before, after, resultRef } = action;
  const { rows: [record] } = await tx.query(
    `INSERT INTO player_data_actions(request_id,request_hash,actor,player_id,source_id,operation,reason,
        created_at,completed_at,before_revision,after_revision,result_ref,copy_from,copy_revision)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [id, requestHash, actor, player, source, operation, reason, created, now, before, after, resultRef, action.copyFrom, action.copyRevision]);
  const backup = await tx.query(
    `INSERT INTO player_data_backups(action_id,player_id,schema_version,snapshot,changed_fields,created_at,expires_at)
     SELECT $1,id,$6,COALESCE(backup,'null'::jsonb),$2,$3,$4 FROM players WHERE id=$5`,
    [record.id, changedFields, now, new Date(+now + retentionMs), player, 'replacement' in changedFields ? 2 : 1]);
  if (backup.rowCount !== 1) throw new AdminError('Player unavailable for backup.', 409);
}

export async function history(db: Queryable, player: string, cursor?: string) {
  if (cursor && !/^\d{1,15}-[1-9]\d{0,17}$/.test(cursor)) throw new AdminError('Invalid history cursor.');
  const [date, id] = cursor?.split('-') ?? [];
  const result = await db.query(
    `SELECT a.id,a.actor,a.operation,a.reason,a.before_revision,a.after_revision,a.source_id,a.created_at,
        a.completed_at,a.copy_from,a.copy_revision,b.expires_at
     FROM player_data_actions a LEFT JOIN player_data_backups b ON b.action_id=a.id
     WHERE a.player_id=$1 ${cursor ? 'AND (a.created_at,a.id)<($2,$3)' : ''}
     ORDER BY a.created_at DESC,a.id DESC LIMIT 21`,
    cursor ? [player, new Date(Number(date)), id] : [player]);
  const rows = result.rows.slice(0, 20), last = rows.at(-1);
  return { rows, cursor: result.rows.length > 20 ? +last.created_at + '-' + last.id : undefined };
}

export async function purgeExpired(db: Queryable, now: Date) {
  await db.query(`WITH due AS (
    SELECT id FROM player_data_previews WHERE expires_at <= $1 ORDER BY expires_at,id LIMIT 250 FOR UPDATE SKIP LOCKED
  ) DELETE FROM player_data_previews p USING due WHERE p.id=due.id`, [now]);
  return db.query(`WITH due AS (
    SELECT id FROM player_data_backups WHERE expires_at <= $1 ORDER BY expires_at,id LIMIT 250 FOR UPDATE SKIP LOCKED
  ) DELETE FROM player_data_backups b USING due WHERE b.id=due.id`, [now]);
}
