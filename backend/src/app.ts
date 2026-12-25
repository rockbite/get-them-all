import { storeMinimums } from './storeMinimums';
import { registerBackupMonitoring } from './monitoring/backups';
import { databaseQuery } from './monitoring/database';
import { registerResultsBridge } from './experiments/results/bridge';
import { clientVersionPattern } from './platform/clientVersion';
import { registerCampaignLeaderboard } from './players/campaignLeaderboard';
import { registerLegacyAdTickets } from './players/legacyAdTickets';
import { registerPlayerConfig } from './remoteConfig';
import { registerReminderRoutes } from './notifications/reminders';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import type { ServiceContext, MembershipReader } from './module';
import { ApiError } from './platform/errors';
import { firebaseIdentity } from './players/firebase';
import { registerAccounts, registerRecovery } from './players/accounts';
import { registerPlayers, authenticate } from './players/routes';
import { registerAwards } from './awards/index';
import { registerCompetition } from './competition/index';
import { registerAdmin } from './admin/routes';
import { checkAdminRoute } from './admin/permissions';
import { registerCalendarRoutes } from './calendar/routes';
import { registerContentRoutes } from './content/routes';
import { registerMetrics } from './monitoring/http';
export function buildApp(ctx: ServiceContext, firebase = firebaseIdentity()) {
  const app = Fastify({
    trustProxy: ctx.config.trustProxy,
    loggerInstance: ctx.log,
    bodyLimit: 16384,
    requestTimeout: 5000,
  });
  app.addHook('onRoute', checkAdminRoute);
  if (ctx.metrics && ctx.config.metricsToken) {
    registerMetrics(app, ctx.metrics, ctx.config.metricsToken);
    registerBackupMonitoring(app, ctx.metrics);
  }
  registerResultsBridge(app, ctx);
  app.register(cookie);
  app.register(formbody);
  app.get('/healthz', async () => ({ ok: true }));
  app.get('/readyz', async (_, reply) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all([databaseQuery(ctx.db, 'readiness', 'SELECT 1'), ctx.redis.ping()]),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('timeout')), 1000);
        }),
      ]);
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    } finally {
      clearTimeout(timer);
    }
  });
  let membership: MembershipReader;
  app.register(
    async (api) => {
      api.setErrorHandler((err, _, reply) => {
        const e = err as Error & { statusCode?: number };
        const status = e instanceof ApiError ? e.status : (e.statusCode ?? 500);
        if (status >= 500) ctx.log.error({ err }, 'Player API error');
        if (e instanceof ApiError && e.retryAfter) reply.header('Retry-After', e.retryAfter);
        return reply
          .code(status)
          .send({
            error: {
              code: e instanceof ApiError ? e.code : status >= 500 ? 'internal' : 'bad_request',
              message: status >= 500 ? 'Service unavailable.' : e.message,
              serverTime: ctx.clock.now().toISOString(),
            },
          });
      });
      api.addHook('onRequest', async (req, reply) => {
        reply.header('cache-control', 'no-store');
        const origin = req.headers.origin;
        if (origin && ctx.config.corsOrigins.includes(origin))
          reply
            .header('access-control-allow-origin', origin)
            .header('vary', 'Origin')
            .header('access-control-allow-methods', 'GET, POST, PUT, DELETE')
            .header(
              'access-control-allow-headers',
              'authorization, content-type, range, x-game-client-id, x-client-version, x-client-platform'
            )
            .header('access-control-expose-headers', 'Retry-After, Content-Range');
        if (req.method === 'OPTIONS') return;
        if (
          req.headers['x-game-client-id'] !== ctx.config.gameClientId ||
          !clientVersionPattern.test(String(req.headers['x-client-version'])) ||
          !['android', 'ios', 'web'].includes(String(req.headers['x-client-platform']))
        )
          throw new ApiError(400, 'bad_request', 'Invalid client headers.');
      });
      api.options('/*', (_, reply) => reply.code(204).send());
      api.get('/store-minimums', async () => {
        const { android, ios } = await storeMinimums(ctx);
        return { android, ios };
      });
      registerPlayers(api, ctx);
      registerRecovery(api, ctx, firebase);
      await api.register(async (secured) => {
        secured.addHook('onRequest', (req) => authenticate(req, ctx));
        registerPlayerConfig(secured, ctx);
        registerAccounts(secured, ctx, firebase);
        registerCampaignLeaderboard(secured, ctx);
        registerLegacyAdTickets(secured, ctx);
        registerReminderRoutes(secured, ctx);
        const awards = registerAwards(secured, ctx);
        membership = registerCompetition(secured, ctx, awards.hooks).membership;
        registerCalendarRoutes(secured, ctx, membership, awards.reader);
        registerContentRoutes(secured, ctx);
        secured.setNotFoundHandler((_, reply) =>
          reply
            .code(404)
            .send({
              error: {
                code: 'not_found',
                message: 'Unknown route.',
                serverTime: ctx.clock.now().toISOString(),
              },
            })
        );
      });
    },
    { prefix: '/v1' }
  );
  app.register(async (admin) => {
    await registerAdmin(admin, ctx, membership);
  });
  return app;
}
