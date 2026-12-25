import { readFile } from 'node:fs/promises';
import { readConfig } from '../src/config';
import { createHarness } from './harness';
import { dashboardQa } from './dashboardQa';

const config = readConfig(process.env);
const admin = process.argv[2]?.trim().toLowerCase();
const db = new URL(config.databaseUrl), redis = new URL(config.redisUrl);
const local = (url: URL) => ['localhost', '127.0.0.1'].includes(url.hostname) && !url.search;
if (config.env !== 'local' || !local(db) || !db.pathname.startsWith('/scratch_') ||
    !local(redis) || !config.redisPrefix.startsWith('scratch:') || !config.googleClientId || !admin)
  throw Error('Use local scratch Postgres and Redis, Google sign-in and an explicit company Admin. See dashboard-access.md.');

const host = '127.0.0.1', port = 5203;
const origin = 'http://' + host + ':' + port;
const harness = await createHarness(undefined, {
  host, port, trustProxy: false, adminDashboardUrl: origin + '/admin',
  resendApiKey: process.argv[3] ? (await readFile(process.argv[3], 'utf8')).trim() : config.resendApiKey,
}, undefined, async (app, ctx) => {
  app.addHook('onRequest', async (req, reply) => {
    if (req.host !== host + ':' + port || !req.url.startsWith('/admin')) return reply.code(404).send();
  });
  await dashboardQa(admin)(app, ctx);
});
harness.clock.now = () => new Date(); // Live Google tokens need wall time.
try {
  await harness.app.listen({ host, port });
  console.log('Local dashboard ready at ' + origin + '/admin/qa');
  process.once('SIGINT', harness.close);
  process.once('SIGTERM', harness.close);
} catch (error) {
  await harness.close();
  throw error;
}
