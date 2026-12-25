import { LEGACY_NO_ADS_ID } from '../platform/billing/NoAdsProduct';
import { noopAttribution } from '../platform/attribution/AttributionPort';
import type { StoreAdapter, StorePurchase } from '../platform/billing/StoreAdapter';
import { StoreBilling, type BillingProduct } from '../platform/billing/StoreBilling';
import { debugCheckout } from '../platform/billing/debugCheckout';

// Loopback QA only. Keep the normal receipt validation, delivery and finish order.
export function moderationStore(products: BillingProduct[], userId: string) {
  const queue = 'moderation-qa:pending';
  const read = (): StorePurchase[] => JSON.parse(localStorage.getItem(queue) ?? '[]');
  const write = (rows: StorePurchase[]) => localStorage.setItem(queue,JSON.stringify(rows));
  let interrupt = new URLSearchParams(location.search).has('interrupt');
  const store: StoreAdapter = {
    platform:'android',
    products: async ids => (await debugCheckout(products).prices()).filter(p=>ids.includes(p.productId)),
    async purchase(productId,accountToken,contextId) {
      const proof = crypto.randomUUID();
      const item: StorePurchase = { platform:'android',productId,accountToken,contextId,proof,
        receipt:proof, orderId:proof,pending:false };
      write([...read(),item]);
      return item;
    },
    async restore() {
      const proof = 'local-legacy-' + userId;
      if (read().some(item=>item.proof===proof)) return;
      write([...read(),{platform:'android',productId:LEGACY_NO_ADS_ID,proof,receipt:proof,orderId:proof,
        restored:true,pending:false}]);
    },
    async unfinished() { return read(); },
    async finish(purchase) {
      if (interrupt) {
        interrupt = false;
        throw Error('Simulated interruption after delivery');
      }
      write(read().filter(p=>p.proof !== purchase.proof));
    },
    async onUpdate() { return () => {}; },
  };
  return new StoreBilling(store,{ async validate(purchase) {
    if (!read().some(p=>p.proof === purchase.proof && p.productId === purchase.productId))
      throw Error('Unknown simulation receipt');
    return {transactionId:purchase.proof,test:true};
  } },userId,noopAttribution,products);
}
