import type { Queryable } from '../module';
import type { Pool } from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { validateEventContent } from '../../../src/lte/content/validate';
import { resolveEventContent } from '../../../src/lte/content/resolveEventContent';
import { eventPalette } from '../../../src/lte/content/eventPalette';
import { skinHeading } from '../../../src/lte/content/skinCopy';
import { summarizeEventContent } from '../../../src/lte/content/summarizeEventContent';
import type { ClientCatalog, ContentKind, SkinDoc, RewardPackDoc } from '../../../src/lte/content/types';
import type { LteBalance } from '../../../vendor/lte-runner/src/runtime/types';
import { BUCKET_CAPACITY } from '../competition/constants';
import { ApiError } from '../platform/errors';
export interface ContentAddress {
  id: string;
  version: number;
}
export async function createContent(db: Pool, dir: string) {
  const catalogDir = join(dir, 'client-catalogs'),
    catalogs = new Map<number, ClientCatalog>();
  for (const f of (await readdir(catalogDir)).filter((f) => f.endsWith('.json'))) {
    const catalog = JSON.parse(await readFile(join(catalogDir, f), 'utf8'));
    catalogs.set(catalog.version, catalog);
  }
  const lookup = (n: number) => catalogs.get(n);
  const cache = new Map<string, { sha256: string; bytes: number; json: unknown }>();
  async function load(kind: ContentKind, id: string, version: number, query: Queryable = db) {
    const key = [kind, id, version].join('/');
    const cached = cache.get(key);
    if (cached) return cached;
    const {
      rows: [row],
    } = await query.query(
      'SELECT body,sha256,bytes FROM content_versions WHERE (kind,id,version)=($1,$2,$3)',
      [kind, id, version]
    );
    if (!row) throw new ApiError(404, 'content_not_found', 'Missing published content ' + key);
    const value = {
      sha256: row.sha256 as string,
      bytes: row.bytes as number,
      json: JSON.parse(row.body.toString()) as unknown,
    };
    cache.set(key, value);
    return value;
  }
  async function parts(s: ContentAddress, b: ContentAddress, r: ContentAddress) {
    const [skin, balance, pack] = await Promise.all([
      load('skin', s.id, s.version),
      load('balance', b.id, b.version),
      load('reward-pack', r.id, r.version),
    ]);
    const ref = (a: ContentAddress, d: typeof skin) => ({ ...a, sha256: d.sha256, bytes: d.bytes });
    return {
      refs: { skin: ref(s, skin), balance: ref(b, balance), rewardPack: ref(r, pack) },
      args: [
        skin.json as SkinDoc,
        balance.json as LteBalance,
        pack.json as RewardPackDoc,
        lookup,
        BUCKET_CAPACITY,
      ] as const,
    };
  }
  async function describe(s: ContentAddress, b: ContentAddress, r: ContentAddress) {
    const { refs, args } = await parts(s, b, r);
    const content = resolveEventContent(refs, ...args);
    return {
      ...summarizeEventContent(content),
      scene: eventPalette(content.skin),
      venue: content.venue.layoutId,
      season: content.balance.season.id,
    };
  }
  const previews = new Map<string, Awaited<ReturnType<typeof describe>>>();
  return {
    load,
    async heading(skin: ContentAddress) {
      return skinHeading((await load('skin', skin.id, skin.version)).json as SkinDoc);
    },
    async validate(s: ContentAddress, b: ContentAddress, r: ContentAddress) {
      return validateEventContent(...(await parts(s, b, r)).args);
    },
    async summarize(s: ContentAddress, b: ContentAddress, r: ContentAddress) {
      const key = [s, b, r].map(ref => ref.id + '@' + ref.version).join('/');
      const cached = previews.get(key);
      if (cached) return cached;
      const summary = await describe(s, b, r);
      previews.set(key, summary);
      return summary;
    },
  };
}
export type ContentApi = Awaited<ReturnType<typeof createContent>>;
