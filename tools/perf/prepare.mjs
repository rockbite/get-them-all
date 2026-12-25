// Build a small upload context. Optionally overlay application files from the live production container;
// never reads environment variables, player records, volumes, credentials or node_modules there.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const [directory, mode] = process.argv.slice(2);
if (!directory || !['checkout', 'production'].includes(mode)) throw Error('Usage: node tools/perf/prepare.mjs <new-empty-directory> checkout|production');
const out = path.resolve(directory);
await mkdir(out, { recursive: true });
if ((await readdir(out)).length) throw Error('Output directory must be empty');
const docker = await readFile(path.join(root, 'backend/Dockerfile'), 'utf8');
for (const line of docker.split('\n').filter(line => line.startsWith('COPY '))) {
  for (const input of line.trim().split(/\s+/).slice(1, -1)) {
    const parent = path.dirname(input), name = path.basename(input);
    const names = name.includes('*') ? (await readdir(path.join(root, parent))).filter(n => n.startsWith(name.split('*')[0]) && n.endsWith(name.split('*')[1])) : [name];
    for (const name of names) {
      const relative = path.join(parent, name);
      await mkdir(path.dirname(path.join(out, relative)), { recursive: true });
      await cp(path.join(root, relative), path.join(out, relative), { recursive: true });
    }
  }
}
let productionRuntimeHashes, productionDeployment;
if (mode === 'production') {
  const directories = ['backend/src', 'backend/migrations', 'backend/lte', 'src', 'vendor/lte-runner/src'];
  const script = `const fs=require('fs');const files={};function walk(p){for(const d of fs.readdirSync('/app/'+p,{withFileTypes:true})){const f=p+'/'+d.name;if(d.isDirectory())walk(f);else files[f]=fs.readFileSync('/app/'+f).toString('base64')}}for(const p of ${JSON.stringify(directories)})walk(p);for(const p of ['backend/package.json','vendor/lte-runner/package.json','vendor/lte-runner/package-lock.json'])files[p]=fs.readFileSync('/app/'+p).toString('base64');files['backend/package-lock.json']=fs.readFileSync('/app/package-lock.json').toString('base64');console.log(JSON.stringify(files))`;
  const result = spawnSync('railway', ['ssh', '-p', 'c8447ae9-3d1e-4082-b0f6-f1014bc2a705', '-e', 'a45d2d31-6717-4877-ab6f-c0ce2b9c021d',
    '-s', '189c3245-8de9-4bd9-a29d-579df731f8a8', '--', 'node', '-e', script], {
    encoding: 'utf8', maxBuffer: 100 * 1024 * 1024, env: { ...process.env, RAILWAY_CALLER: 'skill:use-railway@1.8.0', RAILWAY_AGENT_SESSION: 'et-perf-prepare-' + Date.now() },
  });
  if (result.status) throw Error('Production application snapshot failed: ' + result.stderr);
  const deployment = spawnSync('railway', ['deployment', 'list', '--project', 'c8447ae9-3d1e-4082-b0f6-f1014bc2a705',
    '--environment', 'a45d2d31-6717-4877-ab6f-c0ce2b9c021d', '--service', '189c3245-8de9-4bd9-a29d-579df731f8a8', '--json'],
    { encoding: 'utf8', env: { ...process.env, RAILWAY_CALLER: 'skill:use-railway@1.8.0', RAILWAY_AGENT_SESSION: 'et-perf-prepare-' + Date.now() } });
  if (deployment.status) throw Error('Could not identify the production deployment');
  const deployments = JSON.parse(deployment.stdout);
  productionDeployment = deployments.find(d => d.status === 'SUCCESS')?.id;
  if (!productionDeployment) throw Error('No successful production deployment found');
  const files = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
  // Replacement removes checkout files absent from the deployed image, too.
  for (const p of directories) await rm(path.join(out, p), { recursive: true, force: true });
  productionRuntimeHashes = {};
  for (const [relative, base64] of Object.entries(files)) {
    if (relative.startsWith('/') || relative.split('/').includes('..')) throw Error('Invalid snapshot path');
    const data = Buffer.from(base64, 'base64');
    await mkdir(path.dirname(path.join(out, relative)), { recursive: true });
    await writeFile(path.join(out, relative), data);
    productionRuntimeHashes[relative] = createHash('sha256').update(data).digest('hex');
  }
}
await writeFile(path.join(out, 'backend/Dockerfile'), docker);
await mkdir(path.join(out, 'backend/perf'), { recursive: true });
await cp(path.join(root, 'backend/perf/remote'), path.join(out, 'backend/perf/remote'), { recursive: true });
await writeFile(path.join(out, 'backend/perf/Dockerfile'), docker + '\nCOPY backend/perf/remote ./perf/remote\nCMD ["node","--import","tsx","perf/remote/idle.ts"]\n');
const runnerSourceHashes = {};
for (const name of await readdir(path.join(root, 'backend/perf/remote'))) {
  runnerSourceHashes[name] = createHash('sha256').update(await readFile(path.join(root, 'backend/perf/remote', name))).digest('hex');
}
await writeFile(path.join(out, 'backend/perf/remote/build-manifest.json'), JSON.stringify({ schemaVersion: 1, preparedAt: new Date().toISOString(),
  source: mode, productionDeployment, productionRuntimeHashes, runnerSourceHashes }, null, 2));
console.log('Prepared upload context:', out);
