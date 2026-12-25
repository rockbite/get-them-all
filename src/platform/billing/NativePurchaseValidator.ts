import { CapacitorHttp } from '@capacitor/core';
import { PurchaseValidator, type ValidatorConfig } from './PurchaseValidator';

/** The validator has no browser CORS contract. Use native HTTP only for store billing. */
export function createNativePurchaseValidator(
  config: ValidatorConfig,
  http: Pick<typeof CapacitorHttp, 'request'> = CapacitorHttp,
  timeoutMs = 15_000,
): PurchaseValidator {
  return new PurchaseValidator(config, (url, init) => new Promise<Response>((resolve, reject) => {
    const signal = init.signal;
    const aborted = () => reject(new Error('Purchase validation timed out.'));
    if (signal?.aborted) { aborted(); return; }
    signal?.addEventListener('abort', aborted, { once: true });
    void http.request({
      url,
      method: 'POST',
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      data: JSON.parse(String(init.body)),
      responseType: 'text',
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      disableRedirects: true,
    }).then(response => {
      // Capacitor decodes application/json even when responseType is text.
      const body = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
      resolve(new Response(body, { status: response.status }));
    }).catch(reject).finally(() => signal?.removeEventListener('abort', aborted));
  }), timeoutMs);
}
