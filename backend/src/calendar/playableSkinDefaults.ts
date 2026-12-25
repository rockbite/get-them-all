import type { PoolClient } from 'pg';
import type { Queryable } from '../module';
import type { ContentAddress, ContentApi } from '../content/repo';
import type { SkinDoc } from '../../../src/lte/content/types';

interface Offer { skin_id: string; skin_version: number; min_catalog: number }

export async function skinDefaults(db: Queryable, family: string) {
  return (await db.query<Offer>(
    'SELECT skin_id,skin_version,min_catalog FROM playable_skin_defaults WHERE skin_id=$1 ORDER BY min_catalog',
    [family])).rows;
}

export async function offerToRun(db: PoolClient, run: string, offer: Offer) {
  const args = [run, offer.skin_id, offer.skin_version, offer.min_catalog];
  // Keep disabled rows for players whose progress is pinned to an earlier version.
  await db.query(`UPDATE occurrence_playable_skins SET enabled=false
    WHERE occurrence_id=$1 AND skin_id=$2 AND skin_version<>$3 AND min_catalog=$4 AND enabled`, args);
  await db.query(`INSERT INTO occurrence_playable_skins(occurrence_id,skin_id,skin_version,min_catalog)
    VALUES ($1,$2,$3,$4) ON CONFLICT (occurrence_id,skin_version) DO UPDATE SET enabled=true`, args);
}

export async function configurePlayableSkin(db: PoolClient, content: ContentApi, occurrence: string, skin: ContentAddress,
  futureRuns: boolean, now: Date) {
  const doc = await content.load('skin', skin.id, skin.version, db);
  const offer = {skin_id:skin.id, skin_version:skin.version, min_catalog:(doc.json as SkinDoc).requiresCatalog};
  const {rows} = await db.query(`SELECT * FROM occurrences WHERE skin_id=$1 AND state IN ('scheduled','active')
    AND ends_at>$3 AND (id=$2 OR $4) ORDER BY id FOR UPDATE`, [skin.id, occurrence, now, futureRuns]);
  if (!rows.some(run => run.id === occurrence)) throw Error('Expected an active or scheduled run of ' + skin.id);
  for (const run of rows) {
    if (run.skin_version === skin.version) throw Error(run.id + ' already uses this package as its base skin');
    const issues = await content.validate(skin, {id:run.balance_id,version:run.balance_version},
      {id:run.reward_pack_id,version:run.reward_pack_version});
    if (issues.length) throw Error(run.id + ' ' + JSON.stringify(issues));
    await offerToRun(db, run.id, offer);
  }
  if (futureRuns) await db.query(`INSERT INTO playable_skin_defaults(skin_id,skin_version,min_catalog)
    VALUES ($1,$2,$3) ON CONFLICT(skin_id,min_catalog) DO UPDATE SET skin_version=EXCLUDED.skin_version`,
    [skin.id,skin.version,offer.min_catalog]);
  return rows.map(run => run.id);
}
