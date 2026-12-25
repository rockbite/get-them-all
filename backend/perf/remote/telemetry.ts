import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { monitorEventLoopDelay } from 'node:perf_hooks';

export async function telemetry(db: Pool, redis: Redis) {
  const initial = await redis.info('commandstats');
  const waits: Record<string, number> = {}; let samples = 0, maxConnections = 0, errors = 0;
  const series: { timestamp: string; connections: number; activeWaits: Record<string, number> }[] = [];
  const loop = monitorEventLoopDelay({ resolution: 20 }); loop.enable();
  let pending: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (pending) return;
    pending = db.query(`SELECT state,coalesce(wait_event_type,'CPU') AS wait,count(*)::int AS n
      FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() GROUP BY 1,2`)
      .then(({ rows }) => {
        samples++; maxConnections = Math.max(maxConnections, rows.reduce((a, r) => a + r.n, 0));
        for (const row of rows) if (row.state === 'active') waits[row.wait] = (waits[row.wait] ?? 0) + row.n;
        series.push({ timestamp: new Date().toISOString(), connections: rows.reduce((a, r) => a + r.n, 0),
          activeWaits: Object.fromEntries(rows.filter(r => r.state === 'active').map(r => [r.wait, r.n])) });
      }).catch(() => { errors++; }).finally(() => { pending = undefined; });
  }, 1000);
  const stats = (info: string) => Object.fromEntries([...info.matchAll(/cmdstat_(\w+):calls=(\d+),usec=(\d+)/g)]
    .map(m => [m[1], { calls: Number(m[2]), usec: Number(m[3]) }]));
  return async () => {
    clearInterval(timer); await pending; loop.disable();
    const before = stats(initial), after = stats(await redis.info('commandstats'));
    return { database: { samples, maxConnections, activeWaitSamples: waits, collectionErrors: errors, series },
      redis: Object.fromEntries(Object.entries(after).map(([key, value]) => [key,
        { calls: value.calls - (before[key]?.calls ?? 0), executionMs: (value.usec - (before[key]?.usec ?? 0)) / 1000 }])),
      generator: { rssBytes: process.memoryUsage().rss, eventLoopP99Ms: loop.percentile(99) / 1e6, eventLoopMaxMs: loop.max / 1e6 } };
  };
}
