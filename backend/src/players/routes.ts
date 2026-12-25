import { currentBan } from './bans';
import { defaultProfile } from '../../../src/lte/contract/publicProfile';
import { randomBytes, createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ServiceContext } from '../module';
import { ApiError } from '../platform/errors';
import { rateLimit } from '../platform/rateLimit';
export function registerPlayers(api: FastifyInstance, ctx: ServiceContext) {
  api.post('/players', async (req, reply) => {
    await rateLimit(ctx, 'registration:' + req.ip, 30, 3600);
    const installation = (req.body as { installationId?: string })?.installationId;
    if (typeof installation !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(installation))
      throw new ApiError(400, 'bad_request', 'Invalid installationId.');
    const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
    const secret = randomBytes(32),
      id = 'p-' + Array.from(randomBytes(16), (byte) => alphabet[byte & 31]).join('');
    const now = ctx.clock.now();
    await ctx.db.query(
      'INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        id,
        installation,
        createHash('sha256').update(secret).digest(),
        req.headers['x-client-platform'],
        req.headers['x-client-version'],
        now, defaultProfile(installation),
      ]
    );
    return reply
      .code(201)
      .send({ playerId: id, secret: secret.toString('base64url'), serverTime: now.toISOString() });
  });
}
export async function authenticate(req: FastifyRequest, ctx: ServiceContext) {
  const token = /^Bearer (p-[a-z0-9]{3,32})\.([\w-]{43})$/.exec(req.headers.authorization ?? '');
  const row = token && (await ctx.db.query(
    'SELECT blocked, deleted_at, created_at FROM players WHERE id=$1 AND (deleted_at IS NOT NULL OR secret_hash=$2 OR EXISTS ' +
    '(SELECT 1 FROM player_sessions WHERE player_id=$1 AND secret_hash=$2))',
    [token[1], createHash('sha256').update(Buffer.from(token[2], 'base64url')).digest()]
  )).rows[0];
  if (row?.deleted_at) throw new ApiError(410, 'account_deleted', 'This account was deleted.');
  if (!row || !token) {
    await rateLimit(ctx, 'auth:' + req.ip, 20, 60);
    throw new ApiError(401, 'unauthorized', 'Invalid player credential.');
  }
  const route = req.routeOptions.url;
  const exempt = route === '/v1/account/restriction' || route?.startsWith('/v1/legacy-ad-tickets');
  if (row.blocked && !exempt && (await currentBan(ctx,token[1])).ban) throw new ApiError(403, 'player_blocked', 'Player access is blocked.');
  req.player = { id: token[1], createdAt: row.created_at };
  await rateLimit(ctx, 'player:' + token[1], 120, 60);
}
