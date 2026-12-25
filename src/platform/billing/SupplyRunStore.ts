import type { CampaignSupplyRun } from '../../game/offers/CampaignSupplyRun';
import type { SupplyTarget } from '../../game/offers/SupplyRunData';
import type { Message } from '../../localization';
import type { PackCheckout } from './CurrencyPackStore';
import { StoreError, type StoreProduct } from './StoreAdapter';

export class SupplyRunStore {
  private quotes: readonly StoreProduct[] = [];
  private loading = false;
  private refreshAt = 0;
  revision = 0;

  constructor(private readonly billing: PackCheckout, private readonly offer: CampaignSupplyRun) {}

  refresh(now: number) {
    if (!this.billing || this.loading || now < this.refreshAt) return;
    this.refreshAt = now + 60_000;
    this.loading = true;
    void this.billing.prices().then(products => { this.quotes = products; }, () => { this.quotes = []; })
      .finally(() => { this.loading = false; this.revision++; });
  }
  price(sku: string) {
    return this.quotes.find(p => p.productId === sku && p.supportsPurchaseContext && p.currency && p.price !== null && p.price > 0)?.priceLabel;
  }
  async buy(target: SupplyTarget, sku: string): Promise<Message | undefined> {
    if (!this.billing || !this.price(sku)) return 'Store unavailable. Try again later.';
    let context: string | undefined;
    try {
      const confirmed = await this.billing.buy(sku, true, (existing, owner) => {
        if (!owner) throw Error('Missing store account binding');
        return context = this.offer.reserve(target, sku, owner, existing);
      });
      if (!confirmed) return 'Waiting for purchase confirmation.';
    } catch (error) {
      // Finishing or attribution may retry after the verified grant was already saved.
      if (context && this.offer.state?.orders[context]?.receipt) return;
      if (error instanceof StoreError && error.code === 'pending' && context) {
        this.offer.waiting(context);
        return 'Waiting for purchase confirmation.';
      }
      if (error instanceof StoreError && error.code === 'cancelled') return 'Purchase cancelled.';
      return 'Purchase unconfirmed. Try again later.';
    }
  }
}
