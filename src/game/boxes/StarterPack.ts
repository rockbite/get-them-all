import { BigNumber } from '../../game-data/BigNumber';
import { PACKAGE_ID } from '../../shared/constants';

export const starterPack = {
  manager: 'smiling-president',
  productId: PACKAGE_ID + '.president_starter_pack',
  priceUsd: 1.99,
  gems: new BigNumber('100'),
  durationMs: 7 * 24 * 60 * 60 * 1000,
};

export const premiumStarterPack = {
  manager: 'nasser',
  productId: PACKAGE_ID + '.nasser_starter_pack',
  priceUsd: 197,
  gems: new BigNumber('22000'),
  tickets: new BigNumber('840'),
  boxes: 12,
  profitMultiplier: 2,
  durationMs: 24 * 60 * 60 * 1000,
} as const;

export type StarterPackChoice = 'undecided' | 'classic' | 'premium';
