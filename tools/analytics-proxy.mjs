// Browser-only relay to the fixed Rockbite receiver, which does not serve CORS headers.
// No server credential, cookies, arbitrary destination, redirects, or cached acknowledgements.
const UPSTREAM = 'https://analytics.svc.rockbitegames.com/api/external';
const ROUTES = new Map([
  ['/api/analytics/token', '/token'],
  ['/api/analytics/logEventsBatch', '/logEventsBatch'],
]);
const MAX_BYTES = 1024 * 1024;

export function createAnalyticsProxy(fetcher = fetch) {
  return async (request, response) => {
    let url;
    try { url = new URL(request.url ?? '/', 'http://localhost'); }
    catch { return false; }
    if (url.pathname !== '/api/analytics' && !url.pathname.startsWith('/api/analytics/')) return false;
    const fail = (status, message) => {
      if (response.destroyed || response.writableEnded) return true;
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Connection: 'close' });
      response.end(JSON.stringify({ error: message }));
      return true;
    };
    const endpoint = ROUTES.get(url.pathname);
    if (!endpoint || url.search) return fail(404, 'Unknown analytics endpoint');
    if (request.method !== 'POST') { response.setHeader('Allow', 'POST'); return fail(405, 'POST required'); }
    const origin = request.headers.origin;
    if (request.headers['sec-fetch-site'] === 'cross-site' || origin &&
      ![`https://${request.headers.host}`, `http://${request.headers.host}`].includes(origin))
      return fail(403, 'Same-origin requests required');
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) return fail(415, 'JSON required');
    if (Number(request.headers['content-length']) > MAX_BYTES) return fail(413, 'Analytics request too large');

    const abort = new AbortController();
    const timeout = setTimeout(() => {
      abort.abort();
      if (!request.complete) request.destroy();
    }, 15_000);
    const closed = () => abort.abort();
    response.on('close', closed);
    try {
      const chunks = []; let bytes = 0;
      // Keep the socket available to return 413 when a chunked body exceeds the bound.
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) return fail(413, 'Analytics request too large');
        chunks.push(chunk);
      }
      const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
      const authHeader = endpoint === '/token' ? 'x-client-secret' : 'authorization';
      if (typeof request.headers[authHeader] === 'string') headers[authHeader] = request.headers[authHeader];
      const upstream = await fetcher(UPSTREAM + endpoint, {
        method: 'POST', headers, body: Buffer.concat(chunks), redirect: 'error', signal: abort.signal,
      });
      const body = []; let received = 0;
      if (upstream.body) for await (const chunk of upstream.body) {
        received += chunk.length;
        if (received > MAX_BYTES) throw new Error('Analytics response too large');
        body.push(chunk);
      }
      response.writeHead(upstream.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(Buffer.concat(body));
      return true;
    } catch {
      // Never log credential-bearing requests or claim success on an uncertain delivery.
      return fail(abort.signal.aborted ? 504 : 502, 'Analytics receiver unavailable');
    } finally {
      clearTimeout(timeout); response.off('close', closed);
    }
  };
}
