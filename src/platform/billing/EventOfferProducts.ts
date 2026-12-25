import { PACKAGE_ID } from '../../shared/constants';
import type { StorePlatform, StoreProduct } from './StoreAdapter';

export interface EventOfferProductBinding {
  balanceId: string;
  purchaseReferenceName: string;
  productIds: Partial<Record<StorePlatform, string>>;
}

export const eventOfferTiers = [199, 299, 499, 699, 999, 1299, 1499, 1999, 2799, 4999] as const;
export const eventProductId = (cents: number) => PACKAGE_ID + '.lte_offer_' + cents;

// US tiers authored for Godzilla. The pinned balance supplies the crate and activation for each reference.
const godzillaPrices = [199, 999, 299, 499, 699, 1499, 499, 999, 1999, 1999, 999] as const;

// Android purchase references from the October 27 GenericParty capture in docs/lte/tpb-balances/offers.csv.
const genericPartyPrices = {
  GenericPartyGlobalPromoData1: 499,
  Event12Promo1: 499,
  Event12Promo2: 499,
  Event12Promo3: 999,
  Event12Promo4: 1999,
  Event12Promo5: 1999,
} satisfies Record<string, typeof eventOfferTiers[number]>;

// The Outpost XML uses rounded USD tiers. Use the closest published Play tier, rounding ties down.
const outpostPrices = {
  'lteo.custom3': 299, 'lteo.custom5': 499, 'lteo.custom6': 499, 'lteo.custom7': 699,
  'lteo.custom10': 999, 'lteo.custom11': 999, 'lteo.custom15': 1499, 'lteo.custom19': 1999,
  'lteo.custom30': 2799, 'lteo.custom49': 4999,
  'lteo.lho5': 499, 'lteo.lho10': 999, 'lteo.lho25': 2799,
} satisfies Record<string, typeof eventOfferTiers[number]>;

export const eventOfferProductBindings: readonly EventOfferProductBinding[] = [
  ...godzillaPrices.map((cents, index) => ({
    balanceId: 'tpb-b2',
    purchaseReferenceName: 'mi-SWPromo' + (index + 1) + 'data',
    productIds: { android: eventProductId(cents), ios: eventProductId(cents) },
  })),
  ...Object.entries(genericPartyPrices).map(([purchaseReferenceName, cents]) => ({
    balanceId: 'tpb-genericparty',
    purchaseReferenceName,
    productIds: { android: eventProductId(cents), ios: eventProductId(cents) },
  })),
  ...Object.entries(outpostPrices).map(([purchaseReferenceName, cents]) => ({
    balanceId: 'idle-outpost-b3',
    purchaseReferenceName,
    productIds: { android: eventProductId(cents), ios: eventProductId(cents) },
  })),
];

export function eventOfferStoreQuote(
  balanceId: string,
  reference: string | undefined,
  platform: StorePlatform,
  products: readonly StoreProduct[],
  bindings: readonly EventOfferProductBinding[] = eventOfferProductBindings,
): StoreProduct | null {
  if (!reference) return null;
  const matches = bindings.filter((b) => b.balanceId === balanceId && b.purchaseReferenceName === reference);
  const productId = matches.length === 1 && matches[0].productIds[platform];
  if (!productId) return null;
  const quote = products.find((product) => product.productId === productId);
  if (
    !quote?.priceLabel.trim() ||
    !quote.currency ||
    quote.price === null ||
    !Number.isFinite(quote.price) ||
    quote.price <= 0
  )
    return null;
  return quote;
}
