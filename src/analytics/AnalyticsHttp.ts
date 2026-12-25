import { CapacitorHttp, type HttpOptions, type HttpResponse } from '@capacitor/core';
import type { AnalyticsFetch } from './RockbiteBatch';
export type { AnalyticsFetch } from './RockbiteBatch';

const ROCKBITE_ENDPOINT = 'https://analytics.svc.rockbitegames.com/api/external';

/** Ingestion has no browser CORS support: web uses its host's relay, native uses the HTTP bridge. */
export function createAnalyticsFetch(isNative: boolean, deps: {
  readonly web: typeof fetch;
  readonly native: (options: HttpOptions) => Promise<HttpResponse>;
} = { web: (url, init) => fetch(url, init), native: options => CapacitorHttp.request(options) }): AnalyticsFetch {
  if (!isNative) return (url, init) => {
    // Only the production receiver uses the relay; explicit local/fake receivers keep their URL.
    const endpoint = url.slice(ROCKBITE_ENDPOINT.length);
    const hosted = url.startsWith(ROCKBITE_ENDPOINT) && ['/token', '/logEventsBatch'].includes(endpoint);
    return deps.web(hosted ? `/api/analytics${endpoint}` : url, hosted ? { ...init, credentials: 'omit' } : init);
  };
  return async (url, init) => {
    const signal = init.signal;
    signal?.throwIfAborted();
    const request = deps.native({
      url, method: init.method ?? 'POST',
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      data: JSON.parse(String(init.body)), responseType: 'json',
      connectTimeout: 15_000, readTimeout: 15_000,
    });
    // The bridge cannot cancel an in-flight native request. Stop waiting at the caller's
    // deadline; the durable queue keeps the same event IDs if a later retry is needed.
    let onAbort: (() => void) | undefined;
    try {
      const response = await (signal ? Promise.race([request, new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) onAbort();
      })]) : request);
      return {
        status: response.status, ok: response.status >= 200 && response.status < 300,
        json: async () => typeof response.data === 'string' ? JSON.parse(response.data) : response.data,
      };
    } finally {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    }
  };
}
