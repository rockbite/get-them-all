import type { contentBucket } from './bucket';
import { readFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { Pool } from 'pg';
import type { PublishedEntry, PublishedFile, SkinDoc } from '../../../src/lte/content/types';
import { transaction } from '../platform/db';
async function checked(dir: string, stamp: PublishedFile) {
  const file = resolve(dir, stamp.file);
  if (!file.startsWith(resolve(dir) + sep)) throw Error('File outside content directory: ' + stamp.file);
  const body = await readFile(file);
  if (body.length !== stamp.bytes || createHash('sha256').update(body).digest('hex') !== stamp.sha256)
    throw Error('Hash or byte length mismatch: ' + stamp.file);
  return body;
}
export async function syncContent(db: Pool, dir: string, now: Date, bucket?: ReturnType<typeof contentBucket>) {
  const ledger = JSON.parse(await readFile(resolve(dir, 'published.json'), 'utf8')) as {
    entries: PublishedEntry[];
  };
  await transaction(db, async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(5192002)');
    const seen = new Set<string>();
    for (const e of ledger.entries) {
      const key = e.kind + ' ' + e.id + '@' + e.version;
      try {
        if (seen.has(key)) throw Error('Duplicate ledger entry');
        seen.add(key);
        const body = await checked(dir, e);
        const { rows } = await tx.query(
          'SELECT sha256 FROM content_versions WHERE (kind,id,version)=($1,$2,$3)',
          [e.kind, e.id, e.version]
        );
        if (rows.length && rows[0].sha256 !== e.sha256) throw Error('Stored version differs from ledger');
        await bucket?.put(e.sha256, body);
        if (!rows.length)
          await tx.query(
            'INSERT INTO content_versions(kind,id,version,body,body_gzip,sha256,bytes,published_at,synced_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [e.kind, e.id, e.version, body, gzipSync(body), e.sha256, e.bytes, e.publishedAt, now]
          );
        if (e.kind === 'skin') {
          const skin = JSON.parse(body.toString()) as SkinDoc;
          if (Object.keys(e.assets ?? {}).length !== Object.keys(skin.assets).length) throw Error('Skin asset list differs from ledger');
          for (const [name, asset] of Object.entries(skin.assets)) {
            const ledgerAsset = e.assets?.[name];
            if (
              !ledgerAsset ||
              resolve(dir, ledgerAsset.file) !== resolve(dir, dirname(e.file), asset.file) ||
              ledgerAsset.sha256 !== asset.sha256 ||
              ledgerAsset.bytes !== asset.bytes
            )
              throw Error('Skin asset differs from ledger');
            const bytes = await checked(dirname(resolve(dir, e.file)), asset);
            const existing = await tx.query(
              'SELECT sha256,bytes FROM content_assets WHERE (skin_id,skin_version,file)=($1,$2,$3)',
              [e.id, e.version, asset.file]
            );
            await bucket?.put(asset.sha256, bytes);
            if (existing.rows.length) {
              if (existing.rows[0].sha256 !== asset.sha256 || existing.rows[0].bytes !== asset.bytes)
                throw Error('Stored asset differs from ledger: ' + asset.file);
              continue;
            }
            await tx.query(
              'INSERT INTO content_assets(skin_id,skin_version,file,body,sha256,bytes) VALUES($1,$2,$3,$4,$5,$6)',
              [e.id, e.version, asset.file, bytes, asset.sha256, asset.bytes]
            );
          }
        }
      } catch (err) {
        throw Error(key + ': ' + String(err));
      }
    }
    for (const row of (await tx.query('SELECT kind,id,version FROM content_versions')).rows) {
      const key = row.kind + ' ' + row.id + '@' + row.version;
      if (!seen.has(key)) throw Error('Withdrawn published version: ' + key);
    }
  });
}
