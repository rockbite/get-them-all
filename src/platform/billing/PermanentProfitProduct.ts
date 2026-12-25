import type { CampaignRingShop } from '../../game/session/CampaignRingShop';
import { PACKAGE_ID } from '../../shared/constants';
import type { BillingProduct } from './StoreBilling';

export const permanentProfitId = PACKAGE_ID + '.permanent_double_profit';
export const permanentProfitUsd = 4.70;

export function permanentProfitProduct(shop: CampaignRingShop): BillingProduct {
  return {
    productId: permanentProfitId,
    skuGroup: 'permanent_profit',
    listPriceUsd: permanentProfitUsd,
    consumable: false,
    storeAccountEntitlement: true,
    owned: () => shop.ownsDoubleProfit,
    async grant(receipt) { shop.grantPermanentProfit(receipt); },
  };
}
