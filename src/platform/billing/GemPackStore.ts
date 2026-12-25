import { gemPacks, type GemPack } from '../../game/boxes/GemPacks';
import { supplyRunPacks } from '../../game/offers/SupplyRunData';
import type { GameSession } from '../../game/GameSession';
import { CurrencyPackStore, type PackCheckout } from './CurrencyPackStore';
import type { BillingProduct } from './StoreBilling';

function gemProduct(game: GameSession, { productId, amount, listPriceUsd }: GemPack, group: 'gems' | 'sandwich_offer'): BillingProduct {
  return {
    productId, listPriceUsd, skuGroup: group, consumable: true, requiresContext: group === 'sandwich_offer',
    contextOwner(id) {
      const order = game.inventory.supplyRun.state?.orders[id];
      return order?.sku === productId ? order.owner : undefined;
    },
    async grant(receipt, _test, contextId, origin) {
      if (contextId) return game.inventory.supplyRun.grantPurchase(contextId, productId, receipt, undefined, origin);
      if (group === 'sandwich_offer') throw Error('Missing Special Delivery checkout');
      return game.grantGemPurchase(receipt, amount, productId, origin);
    },
  };
}

export function gemProducts(game: GameSession) {
  return gemPacks.map(pack => gemProduct(game, pack, 'gems'));
}

export function supplyRunProducts(game: GameSession) {
  return supplyRunPacks.map(pack => gemProduct(game, pack, 'sandwich_offer'));
}

export class GemPackStore extends CurrencyPackStore {
  constructor(billing: PackCheckout) { super(billing, '{amount} gems added.'); }
}
