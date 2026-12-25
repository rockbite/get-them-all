import pino from 'pino';
import { Redis } from 'ioredis';
import type { Config } from './config';
import { openDatabase } from './platform/db';
import { createContent } from './content/repo';
import { Calendar } from './calendar/window';
import type { ServerClock } from './module';
import { BackendMetrics } from './monitoring/metrics';
import { monitorDatabase } from './monitoring/database';
export async function createContext(config: Config, customClock?: ServerClock) {
  const log = pino({ redact: ['req.headers.authorization', 'req.headers.cookie'] });
  const db = openDatabase(config.databaseUrl, config.dbPoolMax, log);
  const redis = new Redis(config.redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    commandTimeout: 700,
  });
  redis.on('error', () => {}); // Readiness and rate-limit paths report outages.
  let offset = 0;
  async function syncClock() {
    const start = Date.now();
    const {
      rows: [row],
    } = await db.query('SELECT clock_timestamp() AS now');
    offset = row.now.getTime() - (start + Date.now()) / 2;
    if (Math.abs(offset) > 2000) log.warn({ offset }, 'Database and process clocks differ');
  }
  const clock = customClock ?? { now: () => new Date(Date.now() + offset) };
  let metrics: BackendMetrics | undefined;
  try {
    if (!customClock) await syncClock();
    const content = await createContent(db, config.contentDir);
    if (config.metricsToken) {
      metrics = new BackendMetrics(db, err => log.warn({ err }, 'Metrics observation failed'));
      monitorDatabase(db, metrics, log);
      await metrics.start();
    }
    const timer = customClock
      ? undefined
      : setInterval(() => void syncClock().catch((err) => log.error({ err }, 'Clock sync failed')), 60000);
    timer?.unref();
    return {
      metrics,
      config,
      db,
      redis,
      clock,
      log,
      content,
      calendar: new Calendar(db, clock),
      async close() {
        metrics?.close();
        clearInterval(timer);
        redis.disconnect();
        await db.end();
      },
    };
  } catch (error) {
    metrics?.close();
    redis.disconnect();
    await db.end();
    throw error;
  }
}
