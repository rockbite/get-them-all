import { contentBucket } from './bucket';
import { byteRange } from './range';
import { skinAssetMime } from '../../../src/lte/content/skinAssets';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { ServiceContext } from '../module';
import { ApiError } from '../platform/errors';
export function registerContentRoutes(api: FastifyInstance, ctx: ServiceContext) {
  const bucket = contentBucket(process.env);
  api.addHook('onClose', async () => bucket?.close());
  async function serve(req: FastifyRequest, reply: FastifyReply) {
    const { kind, id, version, file } = req.params as Record<string, string>;
    const noContent = () => new ApiError(404, 'content_not_found', 'Content is not available.');
    const col = (
      { skin: 'skin', balance: 'balance', 'reward-pack': 'reward_pack' } as Record<string, string>
    )[kind];
    if (
      !['skin', 'balance', 'reward-pack'].includes(kind) ||
      !/^\d{1,9}$/.test(version) ||
      (file && kind !== 'skin')
    )
      throw noContent();
    const now = ctx.clock.now();
    const pinned = await ctx.db.query(
      'SELECT 1 FROM occurrences WHERE ' +
        col +
        '_id=$1 AND ' +
        col +
        "_version=$2 AND state NOT IN ('draft','cancelled') AND starts_at <= $3 AND ends_at >= $4 LIMIT 1",
      [id, version, new Date(+now + ctx.config.nextLookaheadDays * 86400000), new Date(+now - 30 * 86400000)]
    );
    if (!pinned.rowCount) {
      if (kind !== 'skin') throw noContent();
      const offered = await ctx.db.query(
        `SELECT 1 FROM occurrence_playable_skins v JOIN occurrences o ON o.id=v.occurrence_id
         WHERE v.skin_id=$1 AND v.skin_version=$2 AND o.state NOT IN ('draft','cancelled')
           AND o.starts_at <= $3 AND o.ends_at >= $4 AND (v.enabled OR EXISTS (
             SELECT 1 FROM bucket_members m WHERE m.occurrence_id=o.id AND m.player_id=$5 AND m.played_skin_version=v.skin_version))
         LIMIT 1`, [id,version,new Date(+now + ctx.config.nextLookaheadDays * 86400000),new Date(+now - 30 * 86400000),req.player.id]);
      if (!offered.rowCount) throw noContent();
    }
    const gzip = !bucket && !req.headers.range && !file && /\bgzip\b(?!\s*;\s*q=0(?:\s|,|$))/.test(req.headers['accept-encoding'] ?? '');
    const {
      rows: [row],
    } = file
      ? await ctx.db.query(
          'SELECT ' + (bucket ? '' : 'body,') + 'bytes,sha256 FROM content_assets WHERE (skin_id,skin_version,file)=($1,$2,$3)',
          [id, version, file]
        )
      : await ctx.db.query(
          'SELECT ' +
            (bucket ? '' : (gzip ? 'body_gzip' : 'body') + ' AS body,') +
            'bytes,sha256 FROM content_versions WHERE (kind,id,version)=($1,$2,$3)',
          [kind, id, version]
        );
    if (!row) throw noContent();
    reply
      .header('cache-control', 'private, max-age=31536000, immutable')
      .header('etag', '"' + row.sha256 + '"')
      .type(
        file
          ? skinAssetMime(file)
          : req.headers.accept === 'application/octet-stream'
            ? 'application/octet-stream'
            : 'application/json; charset=utf-8'
      );
    if (!file) reply.header('vary', 'Accept, Accept-Encoding, Origin');
    reply.header('accept-ranges', 'bytes');
    const range = req.headers.range && byteRange(req.headers.range, row.bytes);
    if (req.headers.range && !range)
      return reply.code(416).header('content-range', 'bytes */' + row.bytes).send();
    if (range) reply.code(206).header('content-range', range.header);
    if (bucket) return reply.send(await bucket.get(row.sha256, range ? 'bytes=' + range.start + '-' + range.end : undefined));
    if (range) return reply.send(row.body.subarray(range.start, range.end + 1));
    if (gzip) reply.header('content-encoding', 'gzip');
    return reply.send(row.body);
  }
  api.get('/content/:kind/:id/:version', serve);
  api.get('/content/:kind/:id/:version/assets/:file', serve);
}
