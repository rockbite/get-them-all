import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';
import { calendarTransaction, fields, insertDraft, parts, publishDraft, type Form, type Occurrence } from '../admin/occurrences';
import type { ContentApi } from '../content/repo';
import { transaction } from '../platform/db';
import type { skinDefaults } from './playableSkinDefaults';

type Offers = Awaited<ReturnType<typeof skinDefaults>>;
type Event = { id: string; form: Form; offers: Offers };
type Snapshot = { events: Event[]; hashes: Record<string, string> };
const actor = 'staging-sync';
const source = (id: string) => 'Imported from production ' + id;

// Deliberately exclude operator notes, weekly templates and per-player skin assignments.
async function readEvents(tx: PoolClient, now: Date): Promise<Event[]> {
  const { rows } = await tx.query<Occurrence>(
    `SELECT id,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,
      reward_pack_id,reward_pack_version,min_client_version
     FROM occurrences WHERE state IN ('scheduled','active') AND ends_at > $1 ORDER BY starts_at`, [now]);
  const events: Event[] = [];
  for (const row of rows) {
    const offers = await tx.query<Offers[number]>(
      `SELECT skin_id,skin_version,min_catalog FROM occurrence_playable_skins
       WHERE occurrence_id=$1 AND enabled ORDER BY min_catalog`, [row.id]);
    events.push({ id: row.id, form: fields({ ...row, note: '' }), offers: offers.rows });
  }
  return events;
}

// Compare immutable published versions and their asset manifests without transferring any asset bodies.
async function packageHashes(tx: PoolClient, events: Event[]) {
  const hashes: Record<string, string> = {};
  for (const { form, offers } of events) {
    const [skin, balance, rewards] = parts(form);
    const refs = [{ kind: 'skin', ...skin }, { kind: 'balance', ...balance }, { kind: 'reward-pack', ...rewards },
      ...offers.map(o => ({ kind: 'skin', id: o.skin_id, version: o.skin_version }))];
    for (const { kind, id, version } of refs) {
      const key = kind + ' ' + id + '@' + version;
      if (hashes[key]) continue;
      const { rows } = await tx.query(
        'SELECT sha256,bytes FROM content_versions WHERE (kind,id,version)=($1,$2,$3)', [kind, id, version]);
      if (!rows.length) throw Error('Missing ' + key);
      hashes[key] = rows[0].sha256 + ':' + rows[0].bytes;
      if (kind === 'skin') {
        const assets = await tx.query('SELECT file,sha256,bytes FROM content_assets WHERE skin_id=$1 AND skin_version=$2', [id, version]);
        for (const asset of assets.rows) hashes[key + '/' + asset.file] = asset.sha256 + ':' + asset.bytes;
      }
    }
  }
  return hashes;
}

async function readOnly<T>(db: Pool, work: (tx: PoolClient) => Promise<T>) {
  return transaction(db, async tx => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    return work(tx);
  });
}

export function productionSnapshot(db: Pool, now = new Date()): Promise<Snapshot> {
  return readOnly(db, async tx => {
    const events = await readEvents(tx, now);
    return { events, hashes: await packageHashes(tx, events) };
  });
}

export function syncStaging(db: Pool, content: ContentApi, snapshot: Snapshot, apply: boolean, now = new Date()) {
  const plan = async (tx: PoolClient) => {
    const { events, hashes } = snapshot;
    const local = await packageHashes(tx, events);
    for (const key of new Set([...Object.keys(hashes), ...Object.keys(local)])) {
      if (local[key] !== hashes[key]) throw Error('Staging content mismatch for ' + key);
    }
    const calendar = await readEvents(tx, now);
    const results: { id: string; stagingId: string | null; action: 'skip' | 'create' }[] = [];
    for (const event of events) {
      const { id, form, offers } = event;
      if (Date.parse(form.endsAt) <= +now) throw Error(id + ' ended during sync. Run again.');
      const [skin, balance, rewards] = parts(form);
      for (const ref of [skin, ...offers.map(o => ({ id: o.skin_id, version: o.skin_version }))]) {
        const issues = await content.validate(ref, balance, rewards);
        if (issues.length) throw Error(id + ': ' + issues.map(i => i.message).join(', '));
      }
      // A previous import may have been moved or cancelled by QA. Never recreate it silently.
      const previous = await tx.query(
        "SELECT occurrence_id FROM occurrence_revisions WHERE actor=$1 AND kind='create' AND reason=$2",
        [actor, source(id)]);
      const existing = calendar.find(e => isDeepStrictEqual(e.form, form) && isDeepStrictEqual(e.offers, offers));
      if (previous.rows.some(row => row.occurrence_id !== existing?.id))
        throw Error(id + ' differs from its previous staging import');
      if (!existing) {
        const overlap = await tx.query(
          `SELECT id FROM occurrences WHERE state IN ('scheduled','active','ended','finalized')
           AND starts_at < $2 AND ends_at > $1`, [form.startsAt, form.endsAt]);
        if (overlap.rowCount) throw Error(id + ' overlaps staging ' + overlap.rows[0].id);
      }
      results.push({ id, stagingId: existing?.id ?? null, action: existing ? 'skip' : 'create' });
    }
    if (apply) {
      for (const [index, event] of events.entries()) {
        if (results[index].stagingId) continue;
        const reason = source(event.id);
        const id = await insertDraft({ content }, tx, { ...event.form, reason }, actor, now);
        // Keep the original window even for an in-progress event. The regular sweep activates it.
        await publishDraft(tx, id, actor, now, null, reason, event.offers);
        results[index].stagingId = id;
      }
    }
    return results;
  };
  return apply ? calendarTransaction({ db }, plan) : readOnly(db, plan);
}
