import type { Pool } from 'pg';
import { defaultProfile, type PublicProfile } from '../../../src/lte/contract/publicProfile';
import { transaction } from '../platform/db';

const pageSize = 25;
const progress = `backup #>> '{campaign,location}' AS location,
  backup #>> '{campaign,levelIndex}' AS level, backup_time`;

interface Player {
  id: string;
  platform: string;
  created_at: Date;
  backup_time: Date | null;
  location: string | null;
  level: string | null;
}
export interface Profile extends Player {
  installation_id: string;
  public_profile: PublicProfile | null;
  client_version: string;
  firebase_methods: string[];
  firebase_method: string | null;
  blocked: boolean;
}
export interface PreviousName { nickname: string; valid_from: Date | null; valid_to: Date }
export interface Result extends Player { name: string; former: string | null }
export interface Matches {
  players: Result[];
  previous?: string;
  next?: string;
  pages?: { current: number; total: number };
  message?: string;
}

// Count the rows before the visible window, even for bookmarked reverse cursors.
function pageNumbers(before: number, total: number) {
  return { current: Math.floor(before / pageSize) + 1, total: Math.ceil(total / pageSize) };
}

// A leading minus seeks from the first row of the current page toward earlier pages.
function pageCursor(cursor: string) {
  const backwards = cursor.startsWith('-');
  const [group, id] = (backwards ? cursor.slice(1) : cursor).split(':');
  return { backwards, group, id };
}

function pageWindow<T>(rows: T[], cursor: string, key: (row: T) => string) {
  const backwards = cursor.startsWith('-');
  const more = rows.length > pageSize;
  const page = rows.slice(0, pageSize);
  if (backwards) page.reverse();
  const previous = backwards ? more : !!cursor;
  const next = backwards || more;
  return {
    page,
    previous: previous && page.length ? '-' + key(page[0]) : undefined,
    next: next && page.length ? key(page[page.length - 1]) : undefined,
  };
}

// Resolve the cursor's registration time in Postgres to preserve sub-millisecond
// precision. Even a deleted player keeps its registration time on the tombstone.
export function browseSql(backwards = false) {
  const order = backwards ? 'ASC' : 'DESC';
  return `SELECT id, public_profile->>'name' AS name, platform, created_at,
    CASE WHEN public_profile IS NULL THEN installation_id END AS default_seed, ${progress}
  FROM players WHERE deleted_at IS NULL
    AND ($1::text IS NULL OR (created_at, id) ${backwards ? '>' : '<'} (SELECT created_at, id FROM players WHERE id=$1))
  ORDER BY created_at ${order}, id ${order} LIMIT ${pageSize + 1}`;
}

// Only the unfiltered list needs a global tally. Read the live registration
// index in the same snapshot, without fetching profiles or saves for the tally.
export const registrationPagesSql = `SELECT count(*) AS total,
  count(*) FILTER (WHERE $1::text IS NOT NULL AND (created_at, id) >
    (SELECT created_at, id FROM players WHERE id=$1)) AS preceding
  FROM players WHERE deleted_at IS NULL`;

export async function browsePlayers(db: Pool, cursor = ''): Promise<Matches> {
  return transaction(db, async tx => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const index = await tx.query(`SELECT 1 FROM pg_index WHERE indrelid='players'::regclass
      AND indexrelid=to_regclass('players_registered') AND indisvalid`);
    if (!index.rowCount) return { players: [], message: 'Player list unavailable. Use the search field above.' };
    const { backwards, id } = pageCursor(cursor);
    const { rows } = await tx.query<Player & { name: string | null; default_seed: string | null }>(
      browseSql(backwards), [id ?? null]);
    const { page, previous, next } = pageWindow(rows, cursor, row => 'b:' + row.id);
    const players = page.map(({ default_seed, name, ...player }) => ({
      ...player, name: default_seed ? defaultProfile(default_seed).name : name ?? 'Unknown', former: null,
    }));
    if (!players.length) return { players };
    if (!previous && !next) return { players, pages: pageNumbers(0, players.length) };
    // Keep navigation usable if an exact tally exceeds the dashboard budget.
    await tx.query("SET LOCAL statement_timeout='500ms'");
    await tx.query('SET LOCAL enable_seqscan=off');
    await tx.query('SAVEPOINT page_tally');
    try {
      const { rows: [stats] } = await tx.query(registrationPagesSql, [previous ? page[0].id : null]);
      return { players, previous, next, pages: pageNumbers(Number(stats.preceding), Number(stats.total)) };
    } catch (error) {
      if ((error as { code?: string }).code !== '57014') throw error;
      await tx.query('ROLLBACK TO SAVEPOINT page_tally');
      return { players, previous, next };
    }
  });
}

export const profileSql = `SELECT id, installation_id, platform, client_version, created_at, blocked,
  public_profile, firebase_methods, firebase_method, ${progress}
  FROM players WHERE id=$1 AND deleted_at IS NULL`;

export async function profileById(db: Pool, id: string) {
  return (await db.query<Profile>(profileSql, [id])).rows[0];
}

export async function previousNames(db: Pool, id: string) {
  return (await db.query<PreviousName>(`SELECT nickname,valid_from,valid_to FROM player_nicknames
    WHERE player_id=$1 AND valid_to IS NOT NULL ORDER BY history_id DESC`, [id])).rows;
}

// Count distinct IDs in the exact B-tree range. Only read history details
// for the requested window, even for very common exact names.
export function exactSql(backwards = false) {
  return `WITH stats AS (
    SELECT count(*) AS total, count(*) FILTER (WHERE player_id ${backwards ? '<' : '<='} $2) AS preceding
    FROM (SELECT DISTINCT player_id FROM player_nicknames WHERE normalized_name=lower($1)) ids
  )
  SELECT stats.*, page.* FROM stats LEFT JOIN (
    SELECT DISTINCT ON (player_id) player_id, nickname, valid_to
    FROM player_nicknames WHERE normalized_name=lower($1) AND ($2::text IS NULL OR player_id ${backwards ? '<' : '>'} $2)
    ORDER BY player_id ${backwards ? 'DESC' : 'ASC'}, valid_to DESC NULLS FIRST, history_id DESC LIMIT ${pageSize + 1}
  ) page ON true ORDER BY page.player_id ${backwards ? 'DESC' : 'ASC'}`;
}

export function partialSql(backwards = false) {
  return `WITH hits AS MATERIALIZED (
    SELECT player_id, nickname, valid_to, history_id, normalized_name
    FROM player_nicknames WHERE normalized_name LIKE lower($1) ESCAPE '!' LIMIT 10001
  ), broad AS (SELECT EXISTS(SELECT FROM hits OFFSET 10000) AS narrow),
  matches AS MATERIALIZED (
    SELECT DISTINCT ON (player_id) player_id, nickname, valid_to
    FROM hits WHERE NOT (SELECT narrow FROM broad)
      AND player_id NOT IN (SELECT player_id FROM hits WHERE normalized_name=lower($3))
    ORDER BY player_id, valid_to DESC NULLS FIRST, history_id DESC
  ), stats AS (
    SELECT count(*) AS total, count(*) FILTER (WHERE player_id ${backwards ? '<' : '<='} $2) AS preceding FROM matches
  )
  SELECT broad.narrow, stats.*, page.* FROM broad CROSS JOIN stats LEFT JOIN (
    SELECT * FROM matches WHERE $2::text IS NULL OR player_id ${backwards ? '<' : '>'} $2
    ORDER BY player_id ${backwards ? 'DESC' : 'ASC'} LIMIT ${pageSize + 1}
  ) page ON true ORDER BY page.player_id ${backwards ? 'DESC' : 'ASC'}`;
}

interface Hit { player_id: string; nickname: string; valid_to: Date | null }
interface HitRow extends Hit { total: string; preceding: string; narrow?: boolean }
const narrow = 'Too many possible matches. Enter more of the nickname.';
let active = 0;

export async function searchNames(db: Pool, name: string, cursor: string): Promise<Matches> {
  if (active >= 2) return { players: [], message: 'Two searches are running. Try again shortly.' };
  active++;
  try {
    return await transaction(db, async tx => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await tx.query("SET LOCAL statement_timeout='500ms'");
      const indexes = await tx.query(`SELECT indisvalid FROM pg_index
        WHERE indrelid=to_regclass('player_nicknames') AND indisvalid
        AND EXISTS (SELECT FROM nickname_rollout WHERE ready_at IS NOT NULL)
        AND indexrelid IN (to_regclass('player_nicknames_exact'),to_regclass('player_nicknames_substring'))`);
      if (indexes.rowCount !== 2) return { players: [], message: 'Nickname search is unavailable. Use a player ID.' };
      await tx.query('SET LOCAL enable_seqscan=off');
      // Exact matches precede partial ones. Walking back across the boundary
      // takes the last partial matches first, then the last exact matches.
      const { backwards, group, id } = pageCursor(cursor);
      const hits: (Hit & { group: string })[] = [];
      let message: string | undefined;
      let total = 0;
      let preceding = 0;
      for (const kind of backwards ? ['p', 'e'] : ['e', 'p']) {
        if (kind === 'p' && !/[a-zA-Z0-9]{3}/.test(name)) continue;
        const boundary = kind === group ? id : null;
        const { rows } = kind === 'e'
          ? await tx.query<HitRow>(exactSql(backwards), [name, boundary])
          : await tx.query<HitRow>(partialSql(backwards), ['%' + name.replace(/[!%_]/g, '!$&') + '%', boundary, name]);
        const stats = rows[0];
        if (stats.narrow) message = narrow;
        total += Number(stats.total);
        if (kind === group) preceding += Number(stats.preceding);
        if (kind === 'e' && group === 'p') preceding += Number(stats.total);
        // The other group can contribute to the total without being on this side of the cursor.
        if (backwards ? group === 'e' && kind === 'p' : group === 'p' && kind === 'e') continue;
        if (stats.player_id) hits.push(...rows.map(hit => ({ ...hit, group: kind })));
      }
      const { page, previous, next } = pageWindow(hits, cursor, hit => hit.group + ':' + hit.player_id);
      if (!page.length) return { players: [], message };
      const players = await tx.query<Result>(`SELECT id, public_profile->>'name' AS name, platform, created_at,
        ${progress} FROM players WHERE id=ANY($1::text[]) AND deleted_at IS NULL`, [page.map(h => h.player_id)]);
      const byId = new Map(players.rows.map(p => [p.id, p]));
      return {
        players: page.map(hit => ({ ...byId.get(hit.player_id)!, former: hit.valid_to ? hit.nickname : null })),
        pages: pageNumbers(backwards ? preceding - page.length : preceding, total),
        message,
        previous,
        next,
      };
    });
  } catch (error) {
    if ((error as { code?: string }).code === '57014') return { players: [], message: narrow };
    throw error;
  } finally {
    active--;
  }
}
