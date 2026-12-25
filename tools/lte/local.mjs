import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
const backend = join(root, 'backend');
const state = join(root, '.local-lte');
const socket = join(state, 'control.sock');
const config = parseEnv(readFileSync(join(backend, 'dev.env'), 'utf8'));
const database = new URL(config.DATABASE_URL);
const redis = new URL(config.REDIS_URL);
const env = { ...process.env, ...config, PGPASSWORD: database.password };
const gameUrl = 'http://127.0.0.1:5291';
const apiUrl = 'http://127.0.0.1:' + config.PORT;
const mode = process.argv[2] ?? 'play';
const children = [];
let stopping = false;
let shutdown;
let control;

function run(file, args, cwd = backend, options = {}) {
  return execFileSync(file, args, { cwd, env, stdio: 'inherit', ...options });
}

function postgresBin() {
  if (process.env.PGBIN) return process.env.PGBIN;
  try { return run('pg_config', ['--bindir'], backend, { stdio: 'pipe', encoding: 'utf8' }).trim(); }
  catch { /* Homebrew installs PostgreSQL 16 keg-only. */ }
  try { return join(run('brew', ['--prefix', 'postgresql@16'], backend, { stdio: 'pipe', encoding: 'utf8' }).trim(), 'bin'); }
  catch { throw Error('Install PostgreSQL 16 and Redis, or set PGBIN to the PostgreSQL bin directory.'); }
}

function launch(name, file, args, cwd = backend, extraEnv = {}) {
  const child = spawn(file, args, { cwd, env: { ...env, ...extraEnv }, stdio: ['ignore', 'inherit', 'inherit'] });
  const done = new Promise(resolve => {
    child.once('error', error => { console.error(error.message); resolve(); });
    child.once('exit', resolve);
  }).then(() => {
    if (!stopping) {
      console.error(name + ' exited. Stopping the local playtest.');
      process.exitCode = 1;
      void stop();
    }
  });
  children.push({ name, child, done });
}

function stop() {
  if (stopping) return shutdown;
  stopping = true;
  shutdown = (async () => {
    for (const { name, child, done } of [...children].reverse()) {
      child.kill(name === 'PostgreSQL' ? 'SIGINT' : 'SIGTERM');
      await done;
    }
    control?.close();
  })();
  return shutdown;
}

async function ready(name, probe) {
  for (let attempt = 0; attempt < 150 && !stopping; attempt++) {
    try { if (await probe()) return; } catch { /* Service is starting. */ }
    await delay(200);
  }
  throw Error(name + ' did not become ready.');
}

async function requestControl(command) {
  const client = connect(socket);
  await once(client, 'connect');
  client.write(command + '\n');
  let answer = '';
  for await (const chunk of client) answer += chunk;
  return answer.trim();
}

async function start() {
  mkdirSync(state, { recursive: true, mode: 0o700 });
  if (existsSync(socket)) {
    try {
      const existing = await requestControl('status');
      console.log('Already running:', existing);
      return;
    } catch (error) {
      if (error.code !== 'ECONNREFUSED' && error.code !== 'ENOENT') throw error;
      if (existsSync(socket)) unlinkSync(socket);
    }
  }
  const bin = postgresBin();
  run(join(bin, 'postgres'), ['--version']);
  run('redis-server', ['--version']);
  const endpoint = mode === 'play' ? gameUrl : apiUrl;
  control = createServer(client => {
    client.once('data', data => {
      if (data.toString().trim() === 'stop') {
        void stop().then(() => client.end('The local LTE stack is stopped.\n'));
      } else client.end(endpoint + '\n');
    });
    client.on('error', () => {});
  });
  control.listen(socket);
  await once(control, 'listening');
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());

  for (const port of [database.port, redis.port, config.PORT, ...(mode === 'play' ? ['5291'] : [])]) {
    const probe = createServer();
    probe.listen(Number(port), '127.0.0.1');
    try { await once(probe, 'listening'); }
    catch { throw Error('Local port ' + port + ' is already in use. Its owner was left running.'); }
    await new Promise(resolve => probe.close(resolve));
  }
  for (const dir of [root, backend]) {
    if (!existsSync(join(dir, 'node_modules', '.bin', 'tsx'))) run('npm', ['ci', '--no-audit', '--no-fund'], dir);
  }
  const cluster = join(state, 'pgdata');
  if (!existsSync(join(cluster, 'PG_VERSION'))) {
    run(join(bin, 'initdb'), ['-D', cluster, '-U', database.username, '--auth=scram-sha-256', '--pwfile=/dev/stdin', '--encoding=UTF8', '--no-locale'],
      backend, { input: database.password + '\n', stdio: ['pipe', 'inherit', 'inherit'] });
  }
  launch('PostgreSQL', join(bin, 'postgres'), ['-D', cluster, '-h', '127.0.0.1', '-p', database.port,
    '-c', 'unix_socket_directories=', '-c', 'shared_buffers=16MB', '-c', 'max_connections=20']);
  const pgArgs = ['-h', '127.0.0.1', '-p', database.port, '-U', database.username];
  await ready('PostgreSQL', () => {
    run(join(bin, 'pg_isready'), [...pgArgs, '-d', 'postgres'], backend, { stdio: 'ignore' });
    return true;
  });
  const dbName = database.pathname.slice(1);
  const found = run(join(bin, 'psql'), [...pgArgs, '-d', 'postgres', '-Atc', "SELECT 1 FROM pg_database WHERE datname='lte'"],
    backend, { stdio: 'pipe', encoding: 'utf8' });
  if (!found.trim()) run(join(bin, 'createdb'), [...pgArgs, dbName]);

  launch('Redis', 'redis-server', ['--bind', '127.0.0.1', '--port', redis.port, '--dir', state,
    '--save', '', '--appendonly', 'no', '--maxmemory', '32mb']);
  await ready('Redis', () => run('redis-cli', ['-h', '127.0.0.1', '-p', redis.port, 'ping'],
    backend, { stdio: 'pipe', encoding: 'utf8' }).trim() === 'PONG');

  for (const cli of ['migrate', 'content-sync', 'playtest-event']) {
    run(process.execPath, ['--import', 'tsx', 'src/cli/' + cli + '.ts']);
  }
  launch('LTE API', process.execPath, ['--import', 'tsx', 'src/main.ts']);
  await ready('LTE API', async () => (await fetch(apiUrl + '/readyz', { signal: AbortSignal.timeout(1000) })).ok);
  if (mode === 'play') {
    run('npm', ['run', 'predev'], root);
    launch('Game', process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5291', '--strictPort'],
      root, { VITE_LTE_BASE_URL: '/api/lte' });
    await ready('Game', async () => (await fetch(gameUrl, { signal: AbortSignal.timeout(1000) })).ok);
    console.log('\nPlay at ' + gameUrl + '/ — open the game console and type: lte unlock');
  }
  console.log('Local backend ' + apiUrl + ' — stop with Ctrl+C or npm run lte:stop');
}

try {
  if (mode === 'stop') {
    try { console.log(await requestControl('stop')); }
    catch (error) {
      if (!['ENOENT', 'ECONNREFUSED'].includes(error.code)) throw error;
      console.log('The local LTE stack is already stopped.');
    }
  } else if (mode === 'play' || mode === 'backend') await start();
  else throw Error('Expected play, backend or stop.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  await stop();
}
