import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.env.PORT || 8796);
const root = new URL('./', import.meta.url);
const configFile = process.env.CLICKHOUSE_CONFIG || join(homedir(), '.config/rockbite-launch-race/connection.json');
const { url, user, password } = JSON.parse(await readFile(configFile, 'utf8'));
const feeds = new Map([
  ['/api/pulse', await cachedFeed('snapshot.sql', 8000)],
  ['/api/habibi', await cachedFeed('habibi.sql', 300000)],
]);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/nasser.png', ['../../docs/manager/roster/nasser/icon.png', 'image/png']],
  ['/icon.png', ['../../android/app/src/main/res/mipmap-xhdpi/ic_launcher.png', 'image/png']],
]);

async function cachedFeed(file, ttl) {
  const sql = await readFile(new URL(file, root), 'utf8');
  let latest;
  let pending;
  return async function snapshot() {
    if (latest && Date.now() - latest.received < ttl) return latest.value;
    if (!pending) {
      pending = fetch(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'X-ClickHouse-User': user, 'X-ClickHouse-Key': password }, body: sql,
      }).then(async response => {
        if (!response.ok) throw new Error('ClickHouse returned ' + response.status);
        const value = await response.json();
        latest = { received: Date.now(), value };
        return value;
      }).finally(() => { pending = undefined; });
    }
    return pending;
  };
}

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET' || !['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const feed = feeds.get(req.url);
    if (feed) {
      const body = JSON.stringify(await feed());
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(body);
      return;
    }
    const flag = /^\/flags\/([a-z]{2})\.png$/.exec(req.url);
    const asset = flag ? ['../../assets/raw/hud/flag-' + flag[1] + '.png', 'image/png'] : assets.get(req.url);
    if (!asset) { res.writeHead(404).end(); return; }
    const body = await readFile(new URL(asset[0], root));
    res.writeHead(200, { 'Content-Type': asset[1] }).end(body);
  } catch (error) {
    if (error.code === 'ENOENT') { res.writeHead(404).end(); return; }
    res.writeHead(503, { 'Content-Type': 'application/json' }).end('{"error":"Live feed unavailable"}');
  }
}).listen(port, '127.0.0.1', () => console.log('Traffic dashboard listening at http://127.0.0.1:' + port));
