import type { BigNumber } from '../../game-data/BigNumber';
import { t, type Message } from '../../localization';
import { StoreError } from './StoreAdapter';
import type { StoreBilling } from './StoreBilling';

export type PackCheckout = Pick<StoreBilling, 'prices' | 'buy'> | null;

interface CurrencyPack { productId: string; amount: BigNumber }
type CreditMessage = '{amount} gems added.' | '{amount} ad tickets added.';

export class CurrencyPackStore {
  constructor(private readonly billing: PackCheckout, private readonly creditMessage: CreditMessage) {}

  async prices() {
    const products = await this.billing?.prices();
    return new Map(products?.map(p => [p.productId, p.priceLabel]));
  }

  async buy(pack: CurrencyPack) {
    return t(await this.buyMessage(pack), { amount: pack.amount.toIntegerString() });
  }

  async buyMessage(pack: CurrencyPack): Promise<Message> {
    if (!this.billing) return 'Store unavailable. Try again later.';
    try {
      if (await this.billing.buy(pack.productId)) return this.creditMessage;
    } catch (error) {
      if (error instanceof StoreError && error.code === 'cancelled') return 'Purchase cancelled.';
      if (!(error instanceof StoreError && error.code === 'pending')) return 'Purchase unconfirmed. Try again later.';
    }
    return 'Waiting for purchase confirmation.';
  }
}
