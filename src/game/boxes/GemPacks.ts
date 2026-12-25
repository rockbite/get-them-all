import { BigNumber } from '../../game-data/BigNumber';
import catalog from '../data/gem-packs.json';
import { PACKAGE_ID } from '../../shared/constants';

// Quantities from Eatventure 1.55.5 ShopConfig. USD list prices are for Get Them Out.
function pack(amount: BigNumber, listPriceUsd: number) {
  const productId = PACKAGE_ID + '.gems_' + amount.toIntegerString();
  return { productId, amount, listPriceUsd };
}

export const gemPacks = catalog.map(({ amount, listPriceUsd }) => pack(new BigNumber(amount), listPriceUsd));

export type GemPack = (typeof gemPacks)[number];
