import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import type { productionSnapshot, syncStaging } from '../calendar/stagingSync';

type Snapshot = Awaited<ReturnType<typeof productionSnapshot>>;
const project = 'c8447ae9-3d1e-4082-b0f6-f1014bc2a705';
const service = 'get-them-out-api';

// Neither database has a public proxy. Run the local sync code in each API container,
// leaving DATABASE_URL there and using the deployed catalog validator on staging.
async function run(environment: 'production' | 'staging', apply: boolean, snapshot?: Snapshot) {
  const staging = environment === 'staging';
  if (staging !== !!snapshot || (apply && !staging)) throw Error('Invalid sync direction');
  const result = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { Pool } from 'pg';
        import { gunzipSync } from 'node:zlib';
        import { productionSnapshot, syncStaging } from './src/calendar/stagingSync';
        const env = process.env;
        if (env.RAILWAY_PROJECT_ID !== '${project}' || env.RAILWAY_SERVICE_NAME !== '${service}' ||
            env.RAILWAY_ENVIRONMENT_NAME !== '${environment}' || env.LTE_ENV !== '${environment}' || !env.DATABASE_URL)
          throw Error('Unexpected Railway target');
        const db = new Pool({ connectionString: env.DATABASE_URL, max: 2, statement_timeout: 10000,
          options: '-c default_transaction_read_only=${apply ? 'off' : 'on'}' });
        try {
          const result = ${staging ? `
            await syncStaging(db, await (await import('./src/content/repo.ts')).createContent(db, env.LTE_CONTENT_DIR),
              JSON.parse(gunzipSync(Buffer.from(process.argv[1], 'base64')).toString()), ${apply})
          ` : 'await productionSnapshot(db)'};
          console.log(JSON.stringify({result}));
        } catch (error) {
          console.log(JSON.stringify({error: error.message}));
        } finally { await db.end(); }
      `,
    },
    platform: 'node', format: 'esm', bundle: true, write: false, minify: true,
    external: ['pg', './src/content/repo.ts'],
  });
  const identity = process.env.RAILWAY_SSH_IDENTITY;
  const ssh = spawnSync('railway', ['ssh', '-p', project, '-e', environment, '-s', service,
    ...(identity ? ['-i', identity] : []), '--', 'node', '--import', 'tsx', '--input-type=module',
    '-e', result.outputFiles[0].text, ...(snapshot ? [gzipSync(JSON.stringify(snapshot)).toString('base64')] : [])],
    { encoding: 'utf8', timeout: 90000 });
  const line = ssh.stdout?.split(/\r?\n/).find(s => s.startsWith('{"result":') || s.startsWith('{"error":'));
  if (!line || ssh.status !== 0) {
    throw Error(environment + ' SSH failed. Check Railway access and RAILWAY_SSH_IDENTITY. ' +
      (ssh.error?.message ?? ssh.stderr?.slice(-400) ?? ''));
  }
  const response = JSON.parse(line);
  if (response.error) throw Error(environment + ': ' + response.error);
  return response.result;
}

async function main() {
  const [mode = '--dry-run', ...extra] = process.argv.slice(2);
  if (extra.length || !['--dry-run', '--apply'].includes(mode))
    throw Error('Usage: npm run sync:events-to-staging -- [--dry-run | --apply]');
  const apply = mode === '--apply';
  const snapshot: Snapshot = await run('production', false);
  const results: Awaited<ReturnType<typeof syncStaging>> = await run('staging', apply, snapshot);
  for (const [i, { id, action, stagingId }] of results.entries()) {
    const { form, offers } = snapshot.events[i];
    const label = action === 'skip' ? 'Skip' : apply ? 'Created' : 'Would create';
    console.log(label, id + (stagingId ? ' → ' + stagingId : ''), form.startsAt, 'to', form.endsAt,
      form.skin, form.balance, form.rewardPack, 'minimum client', form.minClientVersion || 'none',
      ...offers.map(o => 'alternate ' + o.skin_id + '@' + o.skin_version + ' (catalog ' + o.min_catalog + '+)'));
  }
  const created = results.filter(row => row.action === 'create').length;
  console.log(apply ? 'Applied.' : 'Dry run. No writes.', created, apply ? 'created,' : 'to create,',
    results.length - created, 'already present.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
