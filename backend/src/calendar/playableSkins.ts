import type { PoolClient } from 'pg';
import type { Queryable } from '../module';
import { ApiError } from '../platform/errors';
import { parseContentRef, type ContentRef, type OccurrenceDescriptor } from '../../../src/lte/contract/calendar';

export function requestedSkin(body: unknown): ContentRef | undefined {
  if (!body || typeof body !== 'object' || !('playedSkin' in body)) return;
  try { return parseContentRef(body.playedSkin); }
  catch { throw new ApiError(400, 'bad_request', 'Invalid played skin reference'); }
}

export async function offerPlayableSkins(db: Queryable, slots: OccurrenceDescriptor[], catalog: string | undefined, player: string) {
  if (!catalog || !/^[1-9]\d{0,8}$/.test(catalog) || !slots.length) return;
  const {rows} = await db.query<ContentRef & {occurrence_id: string}>(
    `SELECT DISTINCT ON (v.occurrence_id) v.occurrence_id,c.id,c.version,c.bytes,c.sha256
     FROM occurrence_playable_skins v
     JOIN content_versions c ON (c.kind,c.id,c.version)=(v.kind,v.skin_id,v.skin_version)
     LEFT JOIN bucket_members m ON m.occurrence_id=v.occurrence_id AND m.player_id=$3
     WHERE v.occurrence_id=ANY($1::text[]) AND v.min_catalog <= $2
       AND (v.enabled OR m.played_skin_version=v.skin_version)
     ORDER BY v.occurrence_id,(m.played_skin_version=v.skin_version) DESC NULLS LAST,v.min_catalog DESC`,
    [slots.map(o=>o.id), Number(catalog), player]);
  for (const {occurrence_id, ...ref} of rows) slots.find(o=>o.id===occurrence_id)!.playableSkin = ref;
}

/** Join already holds the occurrence's join lock. Setting a skin must never allocate a new rank or slot. */
export async function recordPlayedSkin(tx: PoolClient, occurrence: string, player: string, ref: ContentRef) {
  const {rows} = await tx.query<{classic:boolean; played_skin_version:number|null; enabled:boolean|null}>(
    `SELECT c.version=o.skin_version AS classic,m.played_skin_version,v.enabled
     FROM occurrences o JOIN bucket_members m ON m.occurrence_id=o.id AND m.player_id=$2
     JOIN content_versions c ON c.kind='skin' AND c.id=o.skin_id AND c.id=$3 AND c.version=$4 AND c.sha256=$5 AND c.bytes=$6
     LEFT JOIN occurrence_playable_skins v ON v.occurrence_id=o.id AND v.skin_version=c.version
     WHERE o.id=$1`, [occurrence,player,ref.id,ref.version,ref.sha256,ref.bytes]);
  const choice = rows[0];
  if (!choice || (!choice.classic && !(choice.enabled || choice.played_skin_version === ref.version)))
    throw new ApiError(409,'package_changed','Refresh the available event packages');
  // A fallback on another installation must preserve an existing harbor save's pin.
  if (choice.classic || choice.played_skin_version === ref.version) return;
  if (choice.played_skin_version !== null) throw new ApiError(409,'package_changed','A different event package is already in use');
  await tx.query('UPDATE bucket_members SET played_skin_version=$3 WHERE occurrence_id=$1 AND player_id=$2',[occurrence,player,ref.version]);
}
