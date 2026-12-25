import { PACKAGE_ID, STORAGE_PREFIX } from '../../shared/constants';
import type { BillingProduct } from './StoreBilling';

export const NO_ADS_USD = 4.70;
export const NO_ADS_USD_LABEL = '$' + NO_ADS_USD.toFixed(2);
export const NO_ADS_ID = PACKAGE_ID + '.remove_interstitials';
export const LEGACY_NO_ADS_ID = PACKAGE_ID + '.no_ads';

/** Verified permanent entitlements survive gameplay resets. Legacy receipts also cover banners. */
export function noAdsProduct(storage: Pick<Storage, 'getItem' | 'setItem'>, userId: string, onGrant: () => void,
  recoverOwnership?: BillingProduct['recoverOwnership'], accountProtected?: () => boolean) {
  const key = STORAGE_PREFIX + ':remove-interstitials:' + userId;
  const legacyKey = STORAGE_PREFIX + ':no-ads:' + userId;
  let receipt = storage.getItem(key);
  let legacyReceipt = storage.getItem(legacyKey);
  // A prerelease client cached server-wallet IDs in the installation entitlement slot.
  // Only native receipts at this key can follow the installation across game accounts.
  if (legacyReceipt?.startsWith('ledger:')) legacyReceipt = null;
  const bannersRemoved = () => !!legacyReceipt || !!accountProtected?.();
  const owned = () => !!receipt || bannersRemoved();
  const product: BillingProduct = {
    productId: NO_ADS_ID, skuGroup: 'no_ads', consumable: false, listPriceUsd: NO_ADS_USD, owned,
    async grant(transactionId) {
      if (!receipt) {
        storage.setItem(key, transactionId);
        receipt = transactionId;
        onGrant();
      }
      return { firstPayment: receipt === transactionId };
    },
  };
  const legacyProduct: BillingProduct = {
    productId: LEGACY_NO_ADS_ID, skuGroup: 'no_ads', consumable: false, listPriceUsd: NO_ADS_USD,
    recoveryOnly: true, owned: bannersRemoved, recoverOwnership,
    async grant(transactionId) {
      if (!legacyReceipt) {
        storage.setItem(legacyKey, transactionId);
        legacyReceipt = transactionId;
        onGrant();
      }
      return { firstPayment: legacyReceipt === transactionId };
    },
  };
  return { product, legacyProduct, owned, bannersRemoved };
}
