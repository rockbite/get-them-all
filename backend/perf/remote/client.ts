import { Agent as HttpAgent, request as httpRequest } from 'node:http';
import { Agent as HttpsAgent, request as httpsRequest } from 'node:https';
import { performance } from 'node:perf_hooks';
import { RouteStats } from './stats';
import { playerId, playerSecret, type Fixture } from './fixture';

export class Client {
  routes = new Map<string, RouteStats>();
  private intervalRoutes = new Map<string, RouteStats>();
  interval() {
    const result = Object.fromEntries([...this.intervalRoutes].map(([name, stats]) => [name, stats.json()]));
    this.intervalRoutes.clear(); return result;
  }
  private agent: HttpAgent | HttpsAgent;
  constructor(private base: string, private f: Fixture, maxSockets: number) {
    this.agent = base.startsWith('https:') ? new HttpsAgent({ keepAlive: true, maxSockets }) : new HttpAgent({ keepAlive: true, maxSockets });
  }
  async request(tag: string, player: number, path: string, method = 'GET', body?: unknown,
    validate?: (json: any) => void, range?: string, credential?: string | null): Promise<any> {
    const route = this.routes.get(tag) ?? new RouteStats(); this.routes.set(tag, route);
    const started = performance.now(), data = body === undefined ? undefined : JSON.stringify(body);
    const request = this.base.startsWith('https:') ? httpsRequest : httpRequest;
    let status = 0, bytes = 0, error: string | undefined;
    try {
      const json = await new Promise<any>((resolve, reject) => {
        const req = request(new URL(path, this.base), { agent: this.agent, method, signal: AbortSignal.timeout(10000), headers: {
          ...(credential === null ? {} : { authorization: 'Bearer ' + (credential ?? `${playerId(this.f, player)}.${playerSecret(this.f, player)}`) }),
          'x-game-client-id': 'com.rockbite.getthemout', 'x-client-platform': 'web', 'x-client-version': '0.1.16',
          ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}),
          ...(range ? { range } : {}),
        } }, res => {
          status = res.statusCode ?? 0; const buffers: Buffer[] = [];
          res.on('data', (chunk: Buffer) => { bytes += chunk.length; if (!range) buffers.push(chunk); });
          res.on('error', reject);
          res.on('end', () => {
            try { resolve(range ? { bytes, contentRange: res.headers['content-range'] } : JSON.parse(Buffer.concat(buffers).toString())); }
            catch { reject(Error('invalid_json')); }
          });
        });
        req.on('error', reject); req.end(data);
      });
      if (status < 200 || status >= 300) throw Error(json?.error?.code ?? 'http_' + status);
      validate?.(json);
      return json;
    } catch (e) { error = e instanceof Error ? e.message : 'request_failed'; throw e; }
    finally {
      const ms = performance.now() - started;
      route.add(ms, status, bytes, error);
      const interval = this.intervalRoutes.get(tag) ?? new RouteStats(); this.intervalRoutes.set(tag, interval);
      interval.add(ms, status, bytes, error);
    }
  }
  close() { this.agent.destroy(); }
}
