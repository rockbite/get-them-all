// Real-HTTP observation overhead; no game accounts or external services.
import { fork } from 'node:child_process';
import { request, Agent } from 'node:http';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { BackendMetrics } from '../src/monitoring/metrics';
import { registerMetrics } from '../src/monitoring/http';
const token = 'monitoring-benchmark-local-token-00000000';
if (process.argv[2] === 'server') {
  const app = Fastify({ logger: false });
  const metrics = process.argv[3] === 'on' ? new BackendMetrics({ totalCount: 0, idleCount: 0, waitingCount: 0 }, console.error) : undefined;
  if (metrics) { registerMetrics(app, metrics, token); await metrics.start(); }
  app.get('/v1/sample/:id', async () => ({ ok: true }));
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  let cpu = process.cpuUsage();
  process.on('message', async action => {
    if (action === 'begin') { cpu = process.cpuUsage(); process.send?.({ begun: true }); }
    if (action === 'finish') {
      const used = process.cpuUsage(cpu);
      const started = performance.now();
      if (metrics) for (let i = 0; i < 100; i++) await metrics.refresh();
      process.send?.({ cpuMs: (used.user + used.system) / 1000, rssBytes: process.memoryUsage().rss,
        snapshotBytes: metrics?.read().length ?? 0, snapshotRefreshMeanMs: metrics ? (performance.now() - started) / 100 : 0 });
    }
    if (action === 'close') { await app.close(); metrics?.close(); process.disconnect(); }
  });
  process.send?.({ address });
} else {
  const rounds: unknown[] = [];
  const count = 10000;
  for (const mode of ['off', 'on', 'on', 'off']) {
    const child = fork(fileURLToPath(import.meta.url), ['server', mode], { execArgv: ['--import', 'tsx'], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    const next = () => new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Benchmark child timed out')), 30000);
      child.once('message', message => { clearTimeout(timer); resolve(message); });
    });
    try {
      const { address } = await next();
      const agent = new Agent({ keepAlive: true, maxSockets: 16 });
      async function get(path: string) {
        const started = performance.now();
        return new Promise<number>((resolve, reject) => {
          const req = request(address + path, { agent, headers: { authorization: `Bearer ${token}` } }, res => {
            res.resume(); res.on('end', () => res.statusCode === 200 ? resolve(performance.now() - started) : reject(Error('HTTP ' + res.statusCode)));
          });
          req.on('error', reject); req.end();
        });
      }
      for (let i = 0; i < 1000; i++) await get('/v1/sample/warmup');
      const begun = next(); child.send('begin'); await begun;
      const started = performance.now(), latency: number[] = [];
      let issued = 0;
      await Promise.all(Array.from({ length: 8 }, async () => {
        while (issued < count) { const id = issued++; latency.push(await get('/v1/sample/' + id)); }
      }));
      const elapsedMs = performance.now() - started;
      const report = next(); child.send('finish'); const stats = await report;
      latency.sort((a, b) => a - b);
      let scrape;
      if (mode === 'on') {
        const samples: number[] = [];
        for (let i = 0; i < 100; i++) samples.push(await get('/metrics'));
        samples.sort((a, b) => a - b);
        scrape = { count: samples.length, p95Ms: samples[95] };
      }
      rounds.push({ mode, count, requestsPerSecond: count / elapsedMs * 1000, p50Ms: latency[count / 2], p95Ms: latency[Math.floor(count * .95)], ...stats, scrape });
      agent.destroy(); child.send('close');
      await new Promise(resolve => child.once('exit', resolve));
    } finally { if (child.connected) child.kill(); }
  }
  console.log(JSON.stringify({ node: process.version, note: 'Short loopback no-op HTTP benchmark, not a capacity guarantee. Off/on/on/off order reduces warmup bias.', rounds }, null, 2));
}
