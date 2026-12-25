import type { StorePurchase } from './StoreAdapter';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { playerAnalyticsParams } from '../../analytics/AnalyticsPlayerIdentity';

export interface ValidatorConfig {
  readonly validationBaseUrl: string;
  readonly gameClientId: string;
  readonly packageName: string;
  readonly analytics?: { appId: string; env: string; userId(): string };
}

export interface ValidatedPurchase {
  /** The provider transaction id the validator recorded. */
  readonly transactionId: string;
  /** Only the verifier may classify a store payment. Older responses remain unknown. */
  readonly test?: boolean;
}

/**
 * `rejected`: the validator answered "Invalid Purchase" (401) — the store says this purchase is not
 * genuine. Anything else (network, timeout, 400/403/429/5xx, unknown client id) is a service or
 * configuration problem: the purchase stays unfinished in the store and is retried later.
 */
export class ValidationError extends Error {
  constructor(message: string, readonly rejected: boolean, readonly status: number) {
    super(message);
    this.name = 'ValidationError';
  }
}

export interface PurchaseValidatorPort {
  validate(purchase: StorePurchase, context?: AnalyticsParams, price?: { price?: number; currency?: string }, ownershipOnly?: boolean): Promise<ValidatedPurchase>;
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Client for the Rockbite purchase validator, `POST <base>/api/v1/verify`. The body follows the
 * Root Rush's verifier contract supplies user_id/app_id/env/userParams. The backend creates the
 * typed internal purchase row; this client must never emit another generic purchase row.
 */
export class PurchaseValidator implements PurchaseValidatorPort {
  constructor(
    private readonly config: ValidatorConfig,
    private readonly fetchImpl: Fetch = (input, init) => fetch(input, init),
    private readonly timeoutMs = 15_000,
  ) {}

  async validate(purchase: StorePurchase, context?: AnalyticsParams, price?: { price?: number; currency?: string }, ownershipOnly?: boolean): Promise<ValidatedPurchase> {
    if (context) context = playerAnalyticsParams(context);
    const proof = purchase.platform === 'android'
      ? { platform: 'GOOGLE', productId: purchase.productId, packageName: this.config.packageName, purchaseToken: purchase.proof }
      : { platform: 'APPLE', transactionId: purchase.proof, productId: purchase.productId };
    const analytics = ownershipOnly ? undefined : this.config.analytics;
    const body = { ...proof, ...(analytics ? {
      user_id: context?.user_id ?? analytics.userId(), app_id: analytics.appId, env: analytics.env,
      // Same identifier as af_purchase_token (Play) / StoreKit transaction (Apple).
      userParams: { ...context, user_id: context?.user_id ?? analytics.userId(), app_id: analytics.appId, transaction_id: purchase.proof },
    } : {}), ...(!ownershipOnly && price?.price !== undefined ? { price: price.price } : {}), ...(!ownershipOnly && price?.currency ? { currency: price.currency } : {}) };
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), this.timeoutMs);
    let response: Response;
    let text: string;
    try {
      response = await this.fetchImpl(`${this.config.validationBaseUrl}/api/v1/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-game-client-id': this.config.gameClientId },
        body: JSON.stringify(body),
        signal: abort.signal,
      });
      text = await response.text();
    } catch {
      throw new ValidationError('The purchase validator could not be reached.', false, 0);
    } finally {
      clearTimeout(timer);
    }
    let payload: { success?: unknown; transactionId?: unknown; test?: unknown; error?: unknown } | undefined;
    try { payload = text.length <= 8192 ? JSON.parse(text) : undefined; } catch { payload = undefined; }
    if (response.ok && payload?.success === true && typeof payload.transactionId === 'string' && payload.transactionId)
      return { transactionId: payload.transactionId, ...(typeof payload.test === 'boolean' ? { test: payload.test } : {}) };
    const error = typeof payload?.error === 'string' ? payload.error : 'Unexpected validator response';
    throw new ValidationError(`Purchase validation failed (${response.status}): ${error}`, response.status === 401 && error === 'Invalid Purchase', response.status);
  }
}
