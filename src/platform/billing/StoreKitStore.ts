import { StoreError, type StoreAdapter, type StoreProduct, type StorePurchase } from './StoreAdapter';

export interface StoreKitProductDetails {
  readonly productId: string;
  readonly priceFormatted?: string;
  readonly priceAmountMicros?: number;
  readonly currencyCode?: string;
}

export interface StoreKitTransaction {
  readonly appAccountToken?: string;
  readonly productId: string;
  readonly transactionId: string;
  /** StoreKit 2 signed transaction (JWS). */
  readonly signedTransactionInfo: string;
  readonly revoked?: boolean;
  readonly environment?: string;
  readonly restored?: boolean;
}

interface ListenerHandle { remove(): Promise<void> }

/** Shape of the local `RockbiteStoreKit` Capacitor plugin (native-plugins/rockbite-storekit). */
export interface StoreKitPlugin {
  getProducts(options: { productIds: string[] }): Promise<{ products: StoreKitProductDetails[] }>;
  purchaseProduct(options: { productId: string; appAccountToken: string }): Promise<{ purchase: StoreKitTransaction }>;
  queryUnfinishedTransactions(): Promise<{ purchases: StoreKitTransaction[] }>;
  restorePurchases?(): Promise<void>;
  finishTransaction(options: { transactionId: string }): Promise<{ alreadyFinished: boolean }>;
  addListener(event: 'purchasesUpdated', listener: () => void): Promise<ListenerHandle>;
}

export class StoreKitStore implements StoreAdapter {
  readonly platform = 'ios' as const;
  constructor(private readonly plugin: StoreKitPlugin) {}

  async products(productIds: readonly string[]): Promise<readonly StoreProduct[]> {
    const { products } = await call(() => this.plugin.getProducts({ productIds: [...productIds] }));
    return products.filter(product => !!product.priceFormatted).map(product => ({
      productId: product.productId,
      priceLabel: product.priceFormatted!,
      price: typeof product.priceAmountMicros === 'number' ? product.priceAmountMicros / 1_000_000 : null,
      currency: product.currencyCode || null,
    }));
  }

  async purchase(productId: string, accountToken: string): Promise<StorePurchase> {
    const { purchase } = await call(() => this.plugin.purchaseProduct({ productId, appAccountToken: accountToken }));
    return toPurchase(purchase);
  }

  async unfinished(): Promise<readonly StorePurchase[]> {
    const { purchases } = await call(() => this.plugin.queryUnfinishedTransactions());
    // A refunded transaction is never granted; it stays unfinished and is ignored.
    return purchases.filter(transaction => !transaction.revoked && transaction.transactionId).map(toPurchase);
  }

  async restore(): Promise<void> {
    if (this.plugin.restorePurchases) await call(() => this.plugin.restorePurchases!());
  }

  async finish(purchase: StorePurchase): Promise<void> {
    await call(() => this.plugin.finishTransaction({ transactionId: purchase.proof }));
  }

  async onUpdate(listener: () => void): Promise<() => void> {
    const handle = await this.plugin.addListener('purchasesUpdated', listener);
    return () => { void handle.remove(); };
  }
}

function toPurchase(transaction: StoreKitTransaction): StorePurchase {
  return {
    platform: 'ios',
    ...(transaction.appAccountToken ? { accountToken: transaction.appAccountToken.toLowerCase() } : {}),
    productId: transaction.productId,
    // The validator's Apple contract takes the transaction id and looks it up with the App Store Server API.
    proof: transaction.transactionId,
    orderId: transaction.transactionId,
    pending: false,
    receipt: transaction.signedTransactionInfo,
    ...(transaction.restored ? { restored: true } : {}),
  };
}

async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    const message = error instanceof Error && error.message ? error.message : 'App Store purchase failed.';
    if (code === 'USER_CANCELED') throw new StoreError('cancelled', message);
    if (code === 'PENDING') throw new StoreError('pending', message);
    if (code === 'PRODUCT_NOT_FOUND') throw new StoreError('product-not-found', message);
    if (code === 'PRODUCT_FETCH_FAILED') throw new StoreError('unavailable', message);
    throw new StoreError('failed', message);
  }
}
