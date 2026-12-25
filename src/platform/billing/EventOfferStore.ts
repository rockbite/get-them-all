import type { LteOfferRef } from '../../analytics/PurchaseAnalytics';
import type { ModeController } from '../../lte/ModeController';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { OfferSummary } from '../../lte/economy/EventOffers';
import type { BoxOpening } from '../../lte/economy/EventReadModel';
import type { Message } from '../../localization';
import { eventOfferTiers, eventProductId } from './EventOfferProducts';
import { StoreError, type StorePlatform, type StoreProduct } from './StoreAdapter';
import type { BillingProduct, StoreBilling } from './StoreBilling';

export class EventOfferStore {
  owner?: Pick<ModeController, 'fulfillOffer' | 'reserveOffer' | 'cancelOffer' | 'pendingOffer' | 'offerContextOwner'>;
  private prices: readonly StoreProduct[] = [];
  private priceRequest?: Promise<void>;
  private nextRefresh = 0;
  private active?: { contextId?: string; box?: BoxOpening };
  constructor(private billing: () => Pick<StoreBilling, 'prices' | 'buy'> | null,
    private platform: StorePlatform = 'android') {}

  readonly products: BillingProduct[] = eventOfferTiers.map(cents => {
    const productId = eventProductId(cents);
    return {
      productId, consumable: true, requiresContext: true, skuGroup: 'lte_offer', listPriceUsd: cents / 100,
      contextOwner: contextId => this.owner?.offerContextOwner(productId, contextId),
      grant: async (transactionId, _test, contextId) => {
        if (!this.owner || !contextId) throw Error('Event purchase recovery pending.');
        const box = await this.owner.fulfillOffer(productId, contextId, transactionId);
        if (box && this.active?.contextId === contextId) this.active.box = box;
      },
    };
  });

  refreshPrices(now: number) {
    if (this.priceRequest || now < this.nextRefresh) return this.priceRequest;
    this.nextRefresh = now + 60_000;
    this.priceRequest = this.billing()?.prices().then(products => { this.prices = products; })
      .catch(() => { this.prices = []; }).finally(() => { this.priceRequest = undefined; });
    return this.priceRequest;
  }
  quote(economy: EventEconomy, offer: OfferSummary | string) {
    const quote = economy.offerStoreQuote(offer, this.platform, this.prices);
    return quote?.supportsPurchaseContext ? quote : null;
  }

  async buy(economy: EventEconomy, id: string, quote: StoreProduct, offer?: LteOfferRef): Promise<BoxOpening | Message> {
    const billing = this.billing(), owner = this.owner;
    if (!billing || !owner || this.active) return 'Store unavailable. Try again later.';
    const attempt: { contextId?: string; box?: BoxOpening } = {};
    this.active = attempt;
    try {
      await billing.buy(quote.productId, true, (openContext, installation) => {
        attempt.contextId = owner.reserveOffer(economy, id, quote, openContext, this.platform, installation);
        return attempt.contextId;
      }, offer);
      return attempt.box ?? 'Waiting for purchase confirmation.';
    } catch (error) {
      if (attempt.box) return attempt.box; // The grant is durable even if consuming the token needs a retry.
      if (error instanceof StoreError && error.code === 'pending') {
        if (attempt.contextId) owner.pendingOffer(economy, id, attempt.contextId);
        return 'Waiting for purchase confirmation.';
      }
      if (error instanceof StoreError && error.code === 'cancelled' && attempt.contextId) {
        owner.cancelOffer(economy, id, attempt.contextId);
        return 'Purchase cancelled.';
      }
      return 'Purchase unconfirmed. Try again later.';
    } finally { this.active = undefined; }
  }
}
