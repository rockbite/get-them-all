import { randomUUID } from 'node:crypto';
import type { FastifyInstance, onRouteHookHandler } from 'fastify';
import type { ServiceContext } from '../src/module';
import { readConfig } from '../src/config';
import { openDatabase } from '../src/platform/db';
import { migrate } from '../src/platform/migrate';
import { syncContent } from '../src/content/sync';
import { createContext } from '../src/context';
import { buildApp } from '../src/app';
import type { Config } from '../src/config';
export async function createHarness(firebase?: Parameters<typeof buildApp>[1], overrides: Partial<Config> = {},
  onRoute?: onRouteHookHandler, prepare?: (app: FastifyInstance, ctx: ServiceContext) => Promise<void>) {
  const config = { ...readConfig(process.env), ...overrides };
  const base = openDatabase(config.databaseUrl);
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  await base.query('CREATE SCHEMA ' + schema);
  const uri = new URL(config.databaseUrl);
  uri.searchParams.set('options', '-c search_path=' + schema);
  config.databaseUrl = uri.href;
  config.redisPrefix += 'test:' + schema + ':';
  let time = new Date('2026-12-01T00:00:00Z');
  const clock = {
    now: () => new Date(time),
    set: (date: Date) => {
      time = new Date(date);
    },
  };
  const ctx = await createContext(config, clock);
  ctx.log.level = 'silent';
  const app = buildApp(ctx, firebase);
  if (onRoute) app.addHook('onRoute', onRoute);
  async function close() {
    try {
      await app.close();
      let cursor = '0';
      do {
        const [next, keys] = await ctx.redis.scan(cursor, 'MATCH', config.redisPrefix + '*', 'COUNT', 200);
        cursor = next;
        if (keys.length) await ctx.redis.del(...keys);
      } while (cursor !== '0');
    } finally {
      await ctx.close();
      try {
        await base.query('DROP SCHEMA ' + schema + ' CASCADE');
      } finally {
        await base.end();
      }
    }
  }
  try {
    await migrate(ctx.db);
    await syncContent(ctx.db, config.contentDir, clock.now());
    await prepare?.(app, ctx);
    await app.ready();
    if (ctx.redis.status !== 'ready')
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Test Redis unavailable')), 2000);
        ctx.redis.once('ready', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    return { ctx, app, clock, close };
  } catch (error) {
    await close();
    throw error;
  }
}
