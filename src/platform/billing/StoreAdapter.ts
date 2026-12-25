/** One interface over Google Play Billing and StoreKit 2. BillingService never sees a plugin. */
export type StorePlatform = 'android' | 'ios';

export interface StoreProduct {
  readonly productId: string;
  readonly supportsPurchaseContext?: boolean;
  /** Store-localized price, shown as given (e.g. "€4,99"). */
  readonly priceLabel: string;
  /** Decimal price in `currency`, for revenue reports; null when the store did not supply it. */
  readonly price: number | null;
  readonly currency: string | null;
}

export interface StorePurchase {
  /** Provider-returned binding; absent on older transactions/plugins. */
  readonly accountToken?: string;
  readonly contextId?: string;
  readonly platform: StorePlatform;
  readonly productId: string;
  /** What the validator verifies and what identifies the purchase: Play purchase token or App Store transaction id. */
  readonly proof: string;
  /** Store order id (Play "GPA.…") or App Store transaction id, for reports. Empty when the store gave none. */
  readonly orderId: string;
  /** Play: payment still pending (cash, bank transfer). Never granted or finished in this state. */
  readonly pending: boolean;
  /** Raw receipt for attribution: Play purchase token, or the StoreKit 2 signed transaction JWS. */
  readonly receipt: string;
  /** Previously finished ownership recovered from the store; not a new payment. */
  readonly restored?: boolean;
}

export type StoreErrorCode = 'cancelled' | 'pending' | 'unavailable' | 'product-not-found' | 'busy' | 'failed';

export class StoreError extends Error {
  constructor(readonly code: StoreErrorCode, message: string) {
    super(message);
    this.name = 'StoreError';
  }
}

export interface StoreAdapter {
  readonly platform: StorePlatform;
  products(productIds: readonly string[]): Promise<readonly StoreProduct[]>;
  /** Opens the store sheet with a provider binding UUID (obfuscatedAccountId / appAccountToken). */
  purchase(productId: string, accountToken: string, contextId?: string): Promise<StorePurchase>;
  /** Purchases the store still holds open: unconsumed Play purchases or unfinished StoreKit transactions. */
  unfinished(): Promise<readonly StorePurchase[]>;
  restore?(): Promise<void>;
  /** Consume (consumable) or acknowledge on Play; finish on StoreKit. Call only after a durable grant. */
  finish(purchase: StorePurchase, consumable: boolean): Promise<void>;
  /** Purchases changed outside a checkout (pending payment completed, Ask to Buy approved, …). */
  onUpdate(listener: () => void): Promise<() => void>;
}
