import { uniqueId } from '../UniqueId';
import type { BillingProduct } from './StoreBilling';

/** Web playtests use the normal grants without contacting a payment provider. */
export function debugCheckout(products: readonly BillingProduct[]) {
  return {
    async prices() {
      return products.filter(p => !p.recoveryOnly).flatMap(({ productId, listPriceUsd, requiresContext, contextOwner }) => listPriceUsd === undefined ? [] : [{
        productId, priceLabel: '$' + listPriceUsd.toFixed(2), price: listPriceUsd, currency: 'USD', supportsPurchaseContext: !!requiresContext || !!contextOwner,
      }]);
    },
    async buy(productId: string, _standalone = false, prepareContext?: (openContext?: string, owner?: string) => string) {
      const product = products.find(item => item.productId === productId && !item.recoveryOnly);
      if (!product || (product.requiresContext && !prepareContext) || (prepareContext && !product.requiresContext && !product.contextOwner)) throw Error('Unknown store product.');
      if (!product.owned?.()) await product.grant('debug:' + uniqueId(), true, prepareContext?.(undefined, 'web-playtest'));
      return true;
    },
  };
}
