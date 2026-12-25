import { StoreError, type StoreAdapter, type StoreProduct, type StorePurchase } from './StoreAdapter';

export interface PlayProductDetails {
  readonly productId: string;
  readonly supportsPurchaseContext?: boolean;
  readonly title?: string;
  readonly priceFormatted?: string;
  readonly priceAmountMicros?: number;
  readonly currencyCode?: string;
}

export interface PlayPurchase {
  readonly obfuscatedProfileId?: string;
  readonly obfuscatedAccountId?: string;
  readonly productIds: readonly string[];
  readonly productId: string;
  readonly purchaseToken: string;
  readonly purchaseState: 'purchased' | 'pending' | 'unspecified';
  readonly acknowledged: boolean;
  readonly quantity: number;
  readonly orderId?: string | null;
}

interface ListenerHandle { remove(): Promise<void> }

/** Shape of the local `RockbitePlayBilling` Capacitor plugin (native-plugins/rockbite-play-billing). */
export interface PlayBillingPlugin {
  getProducts(options: { productIds: string[] }): Promise<{ products: PlayProductDetails[] }>;
  purchaseProduct(options: { productId: string; obfuscatedAccountId: string; obfuscatedProfileId?: string }): Promise<{ purchase: PlayPurchase }>;
  queryPurchases(): Promise<{ purchases: PlayPurchase[] }>;
  consumePurchase(options: { purchaseToken: string }): Promise<{ alreadyFinished: boolean }>;
  acknowledgePurchase(options: { purchaseToken: string }): Promise<{ alreadyFinished: boolean }>;
  addListener(event: 'purchasesUpdated', listener: () => void): Promise<ListenerHandle>;
}

export class PlayBillingStore implements StoreAdapter {
  readonly platform = 'android' as const;
  constructor(private readonly plugin: PlayBillingPlugin) {}

  async products(productIds: readonly string[]): Promise<readonly StoreProduct[]> {
    const products: PlayProductDetails[] = [];
    // Keep each Play product-details request within its 20-product limit.
    for (let i = 0; i < productIds.length; i += 20) {
      const batch = await call(() => this.plugin.getProducts({ productIds: productIds.slice(i, i + 20) }));
      products.push(...batch.products);
    }
    return products.filter(product => !!product.priceFormatted).map(product => ({
      productId: product.productId,
      ...(product.supportsPurchaseContext && { supportsPurchaseContext: true }),
      priceLabel: product.priceFormatted!,
      price: typeof product.priceAmountMicros === 'number' ? product.priceAmountMicros / 1_000_000 : null,
      currency: product.currencyCode || null,
    }));
  }

  async purchase(productId: string, accountToken: string, contextId?: string): Promise<StorePurchase> {
    const { purchase } = await call(() => this.plugin.purchaseProduct({ productId, obfuscatedAccountId: accountToken, obfuscatedProfileId: contextId }));
    return toPurchase(purchase);
  }

  async unfinished(): Promise<readonly StorePurchase[]> {
    const { purchases } = await call(() => this.plugin.queryPurchases());
    // Consumables leave this list once consumed. A malformed row must not block the others.
    const open: StorePurchase[] = [];
    for (const purchase of purchases) {
      if (purchase.purchaseState === 'unspecified') continue;
      try { open.push(toPurchase(purchase)); }
      catch { console.warn(`[iap] Skipped an unsupported Google Play purchase of ${purchase.productId}.`); }
    }
    return open;
  }

  async finish(purchase: StorePurchase, consumable: boolean): Promise<void> {
    const purchaseToken = purchase.proof;
    if (consumable) await call(() => this.plugin.consumePurchase({ purchaseToken }));
    else await call(() => this.plugin.acknowledgePurchase({ purchaseToken }));
  }

  async onUpdate(listener: () => void): Promise<() => void> {
    const handle = await this.plugin.addListener('purchasesUpdated', listener);
    return () => { void handle.remove(); };
  }
}

function toPurchase(purchase: PlayPurchase): StorePurchase {
  // Multi-quantity is disabled for every product; anything else is not a purchase this game sells.
  if (purchase.quantity !== 1 || purchase.productIds.length !== 1 || !purchase.purchaseToken)
    throw new StoreError('failed', 'Google Play returned an unsupported purchase. Contact support.');
  return {
    platform: 'android',
    accountToken: purchase.obfuscatedAccountId,
    contextId: purchase.obfuscatedProfileId,
    productId: purchase.productIds[0],
    proof: purchase.purchaseToken,
    orderId: purchase.orderId ?? '',
    pending: purchase.purchaseState === 'pending',
    receipt: purchase.purchaseToken,
    restored: purchase.acknowledged,
  };
}

/** Plugin rejections carry the Play response code; map the ones the UI distinguishes. */
async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    const message = error instanceof Error && error.message ? error.message : 'Google Play Billing failed.';
    if (code === 'USER_CANCELED') throw new StoreError('cancelled', message);
    if (code === 'PRODUCT_NOT_FOUND' || code === 'ITEM_UNAVAILABLE') throw new StoreError('product-not-found', message);
    if (code === 'PURCHASE_IN_PROGRESS') throw new StoreError('busy', message);
    if (code === 'BILLING_UNAVAILABLE' || code === 'SERVICE_UNAVAILABLE' || code === 'SERVICE_DISCONNECTED' || code === 'NETWORK_ERROR' || code === 'FEATURE_NOT_SUPPORTED')
      throw new StoreError('unavailable', message);
    throw new StoreError('failed', message);
  }
}
