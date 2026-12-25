import { PACKAGE_ID } from '../../shared/constants';
import type { AttributionPort } from '../attribution/AttributionPort';
import type { StoreAdapter, StorePurchase } from './StoreAdapter';
import type { PurchaseValidatorPort } from './PurchaseValidator';
import { createNativePurchaseValidator } from './NativePurchaseValidator';
import { createNativeStore } from './nativeStorePlugins';
import { setting, type RuntimeEnv } from '../runtimeConfig';
import type { LteOfferRef, PurchaseAnalytics } from '../../analytics/PurchaseAnalytics';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { StoreError } from './StoreAdapter';

export interface BillingProduct {
  productId: string;
  skuGroup?: string;
  consumable: boolean;
  /** A retired product can fulfill unfinished purchases and restores only. */
  recoveryOnly?: boolean;
  /** This non-consumable can be recovered by the original store account on a new installation. */
  storeAccountEntitlement?: boolean;
  /** Atomically save the entitlement and transaction ID. On retry return the original result. */
  requiresContext?: boolean;
  /** A shared consumable may also be bought from a saved campaign checkout. */
  contextOwner?(contextId: string): string | undefined;
  grant(transactionId: string, test: boolean | undefined, contextId?: string, origin?: AnalyticsParams): Promise<{ firstPayment: boolean } | void>;
  /** A retired permanent entitlement follows the store account across game installations. */
  recoverOwnership?(purchase: StorePurchase): void;
  listPriceUsd?: number;
  /** Existing ownership silently baselines entitlement restores when tracking is introduced. */
  owned?(): boolean;
}

export class StoreBilling {
  private tail: Promise<unknown> = Promise.resolve();
  private checkout = false;
  private interruption = 0;
  constructor(private readonly store: StoreAdapter, private readonly validator: PurchaseValidatorPort,
    private readonly userId: string, private readonly attribution: AttributionPort,
    private readonly catalog: readonly BillingProduct[], private readonly analytics?: PurchaseAnalytics,
    private readonly onVerifiedPurchase?: () => void) {}

  get busy() { return this.checkout; }
  get interruptionVersion() { return this.interruption; }
  async prices() {
    const products = await this.store.products(this.catalog.filter(p => !p.recoveryOnly).map(p => p.productId));
    if (this.store.platform !== 'ios') return products;
    return products.map(quote => this.catalog.some(p => p.productId === quote.productId && p.contextOwner)
      ? { ...quote, supportsPurchaseContext: true } : quote);
  }
  async buy(productId: string, standalone = false, prepareContext?: (openContext?: string, owner?: string) => string, offer?: LteOfferRef) {
    const product = this.catalog.find(p => p.productId === productId && !p.recoveryOnly);
    if (!product || (product.requiresContext && !prepareContext) || (prepareContext && !product.requiresContext && !product.contextOwner)) throw Error('Unknown store product.');
    if (this.checkout) throw Error('Purchase already in progress.');
    this.checkout = true;
    this.interruption++;
    let intent: string | undefined, contextId: string | undefined;
    try {
      const origin = this.analytics?.captureIntent();
      const selection = offer && { offer_id: offer.offer_id, offer_instance_id: offer.offer_instance_id };
      return await this.exclusive(async () => {
        const open = prepareContext && (await this.store.unfinished()).map(p => this.boundPurchase(p, product)).find(p => p.productId === productId);
        if (open && (!open.contextId || open.accountToken?.toLowerCase() !== this.userId.toLowerCase())) return false;
        contextId = prepareContext?.(open?.contextId, this.userId);
        if (open) {
          if (open.contextId !== contextId) throw new StoreError('busy', 'Another purchase is unfinished.');
          return this.verify(open);
        }
        intent = this.analytics?.begin(productId, standalone, origin, selection, contextId);
        // StoreKit echoes one UUID. A saved offer order binds its UUID to this installation
        // before the sheet opens. Ordinary shop purchases still use the installation UUID.
        const account = this.store.platform === 'ios' && contextId && product.contextOwner ? contextId : this.userId;
        const purchase = this.boundPurchase(await this.store.purchase(productId, account, contextId), product);
        if (purchase.productId !== productId || (contextId && purchase.contextId !== contextId)) return false;
        return this.verify(purchase);
      });
    } catch (error) {
      if (intent && error instanceof StoreError && error.code === 'cancelled') this.analytics?.cancelled(productId, intent, contextId);
      throw error;
    }
    finally { this.checkout = false; this.interruption++; }
  }
  async restore() { await this.store.restore?.(); return this.recover(); }
  recover() {
    return this.exclusive(async () => {
      this.analytics?.retry();
      let failure: unknown;
      for (const purchase of await this.store.unfinished()) {
        try { await this.verify(purchase); } catch (error) { failure = error; }
      }
      if (failure) throw failure;
    });
  }
  async listen() {
    const retry = () => void this.recover().catch(() => console.warn('Store purchase recovery pending.'));
    const stop = await this.store.onUpdate(retry);
    retry();
    return stop;
  }
  private exclusive<T>(work: () => Promise<T>) {
    const result = this.tail.then(work);
    this.tail = result.catch(() => {});
    return result;
  }
  private boundPurchase(purchase: StorePurchase, product: BillingProduct): StorePurchase {
    if (purchase.platform !== 'ios' || !purchase.accountToken || purchase.productId !== product.productId) return purchase;
    const contextId = purchase.accountToken.toLowerCase();
    const owner = product.contextOwner?.(contextId);
    return owner ? { ...purchase, accountToken: owner, contextId } : purchase;
  }
  private async verify(purchase: StorePurchase) {
    const product = this.catalog.find(p => p.productId === purchase.productId);
    if (!product) return false;
    purchase = this.boundPurchase(purchase, product);
    const sameInstallation = purchase.accountToken?.toLowerCase() === this.userId.toLowerCase();
    const recoverable = product.storeAccountEntitlement || (product.recoveryOnly && product.recoverOwnership);
    if (!product.consumable && recoverable && (purchase.restored || !sameInstallation)) {
      if (purchase.pending) return false;
      // Old purchases carry the original installation UUID. Restoring ownership
      // must not create a new purchase analytics event on the replacement installation.
      const proof = await this.validator.validate(purchase, undefined, undefined, true);
      if (proof.test !== true) this.onVerifiedPurchase?.();
      await product.grant(proof.transactionId, proof.test);
      product.recoverOwnership?.(purchase);
      await this.store.finish(purchase, false);
      return true;
    }
    if (!sameInstallation || (product.requiresContext && !purchase.contextId)) return false;
    this.analytics?.bind(purchase);
    if (purchase.pending) return false;
    const [quote] = await this.store.products([product.productId]).catch(() => []);
    const price = quote?.price ?? undefined, currency = quote?.currency ?? undefined;
    const verifyLegacyApple = purchase.platform === 'ios' && !!product.recoverOwnership;
    const origin = this.analytics?.validationContext(purchase);
    const proof = await this.validator.validate(purchase, origin, { price, currency }, verifyLegacyApple);
    if (proof.test !== true) this.onVerifiedPurchase?.();
    this.analytics?.prepare(purchase, product.owned?.());
    await product.grant(proof.transactionId, proof.test, purchase.contextId, origin);
    product.recoverOwnership?.(purchase);
    this.analytics?.fulfilled(purchase, proof.transactionId, proof.test, { priceUsd: product.listPriceUsd, skuGroup: product.skuGroup });
    // Both verified real and sandbox payments use the SDK's validation/classification route.
    // The first-purchase milestone is independent of real-money payer status and V2 acceptance.
    if (typeof proof.test === 'boolean' && !purchase.restored && (!this.analytics || this.analytics.attributionEligible(purchase))) {
      const first = this.analytics?.firstPurchase(purchase);
      const captured = await this.attribution.logPurchase({ ...purchase, transactionId: proof.transactionId,
        customerUserId: this.userId, price, currency, test: proof.test, skuGroup: product.skuGroup,
        firstPayment: !!first && first.priceUsd !== undefined, firstPaymentEvent: first?.values });
      if (captured === false) throw Error('Purchase attribution capture pending.');
      // Fulfillment and durable V2 capture have succeeded; keep the original receipt recoverable
      // until its missing authored accounting can release the frozen milestone.
      if (first && first.priceUsd === undefined) throw Error('Purchase USD accounting unavailable; first-purchase milestone pending.');
      const usd = Math.round(product.listPriceUsd ?? 0);
      if (proof.test === false && [2, 5, 10, 15].includes(usd) && this.attribution.enqueueEvent?.(
        'purchase-tier:' + proof.transactionId, usd + '_dollars_purchase', {}) === false) throw Error('Purchase milestone capture pending.');
    }
    await this.store.finish(purchase, product.consumable);
    return true;
  }
}

export function createStoreBilling(platform: 'ios' | 'android' | 'web', env: RuntimeEnv,
  userId: string, attribution: AttributionPort, catalog: readonly BillingProduct[] = [], analytics?: PurchaseAnalytics,
  onVerifiedPurchase?: () => void) {
  const validationBaseUrl = setting(env.VITE_PURCHASE_VALIDATION_BASE_URL).replace(/\/+$/, '');
  const gameClientId = setting(env.VITE_PURCHASE_VALIDATION_CLIENT_ID ?? PACKAGE_ID);
  if (platform === 'web' || !validationBaseUrl || !gameClientId || !catalog.length) return null;
  const validator = createNativePurchaseValidator({ validationBaseUrl, gameClientId, packageName: PACKAGE_ID,
    analytics: { appId: PACKAGE_ID, env: setting(env.VITE_ANALYTICS_ENV) || (env.DEV ? 'dev' : 'prod'), userId: () => userId } });
  return new StoreBilling(createNativeStore(platform), validator, userId, attribution, catalog, analytics, onVerifiedPurchase);
}
