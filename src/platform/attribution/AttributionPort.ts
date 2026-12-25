/**
 * Shared contract for install attribution (AppsFlyer). Ads and IAP report through this port so
 * they never import the AppsFlyer plugin. The attribution owner (src/platform/attribution)
 * provides the real implementation; everything else uses `noopAttribution` until it is wired.
 */
export interface AdRevenueReport {
  readonly network: string;
  readonly adUnitId: string;
  readonly format: 'rewarded' | 'interstitial' | 'banner';
  readonly placement: string;
  /** Revenue in USD as reported by MAX. */
  readonly revenueUsd: number;
  readonly precision?: string;
  readonly country?: string;
}

export interface PurchaseReport {
  readonly productId: string;
  readonly skuGroup?: string;
  /** Original player owner, even if the active account changes during fulfillment/capture. */
  readonly customerUserId?: string;
  /** Local price in the store currency, as a decimal number. */
  readonly price?: number;
  readonly currency?: string;
  readonly transactionId: string;
  readonly platform: 'android' | 'ios';
  /** Raw store proof for AppsFlyer purchase validation (Play purchase token or StoreKit JWS). */
  readonly receipt?: string;
  /** Authoritative classification; the SDK owns sandbox event/revenue handling. */
  readonly test?: boolean;
  /** A fresh verified real or sandbox fulfillment with valid USD accounting. */
  readonly firstPayment?: boolean;
  /** Frozen first-payer payload after fulfillment. Absence preserves pre-cutover pending proof handling. */
  readonly firstPaymentEvent?: Readonly<Record<string, string | number | boolean>>;
}

export interface AttributionPort {
  setCustomerUserId(id: string): void;
  logEvent(name: string, values?: Readonly<Record<string, string | number | boolean>>): void;
  logAdRevenue(report: AdRevenueReport): void;
  /** Resolves after durable capture, never after the SDK/network. False retains store recovery. */
  logPurchase(report: PurchaseReport): void | Promise<boolean>;
  enqueueEvent?(id: string, name: string, values: Readonly<Record<string, string | number | boolean>>): boolean;
  flush?(): void;
  dispose?(): void;
  onAttributionId?(listener: (id: string) => void): () => void;
}

export const noopAttribution: AttributionPort = {
  setCustomerUserId() {},
  logEvent() {},
  logAdRevenue() {},
  logPurchase() {},
};
