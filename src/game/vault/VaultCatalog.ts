import { BigNumber } from '../../game-data/BigNumber';

export const vipRescueFraction = .4;

// The nine retained artifacts keep their reference rank ladders. Unlocks use the compacted slot order.
export const vaultCards = [
  { id: 'vip', maxRank: 20 },
  { id: 'remote', maxRank: 50 },
  { id: 'pickaxe', maxRank: 14 },
  { id: 'hourglass', maxRank: 29 },
  { id: 'tv', maxRank: 24 },
  { id: 'piggy', maxRank: 45 },
  { id: 'knife', maxRank: 45 },
  { id: 'suitcase', maxRank: 45 },
  { id: 'check', maxRank: 20 },
] as const;

export type VaultId = typeof vaultCards[number]['id'];
export type VaultRanks = Partial<Record<VaultId, number>>;
export type VaultMultiplierOrChance = Exclude<VaultId, 'check'>;

const unlockPrices = ['0', '30', '60', '90', '120', '150', '180', '210', '240'].map(n => new BigNumber(n));
const upgradePrices = [
  '10', '20', '40', '60', '90', '120', '160', '200', '250', '300',
  '360', '420', '490', '560', '640', '720', '810', '900', '1000', '1100',
  '1210', '1320', '1440', '1560', '1690', '1820', '1960', '2100', '2250', '2400',
  '2560', '2720', '2890', '3060', '3240', '3420', '3610', '3800', '4000', '4200',
  '4410', '4620', '4840', '5060', '5290', '5520', '5760', '6000', '6250',
].map(n => new BigNumber(n));
const openingGrants = [
  '0', '100', '250', '625', '1560', '3910', '9770', '24400', '61000', '153000', '381000',
  '954000', '2380000', '5960000', '14900000', '37300000', '93100000', '233000000',
  '582000000', '1460000000', '3640000000',
].map(n => new BigNumber(n));
const hourglassMultipliers = [
  1, 1.33, 1.67, 2, 2.33, 2.67, 3, 3.33, 3.67, 4, 4.33, 4.67, 5, 5.33, 5.67,
  6, 6.33, 6.67, 7, 7.33, 7.67, 8, 8.33, 8.67, 9, 9.33, 9.67, 10, 10.3, 10.7,
];

/** A catalog price is shared. Callers copy it before mutation. */
export function vaultPrice(id: VaultId, ownedRank: number) {
  const slot = vaultCards.findIndex(card => card.id === id);
  if (slot < 0 || !Number.isInteger(ownedRank) || ownedRank < 0 || ownedRank >= vaultCards[slot].maxRank) return;
  return ownedRank === 0 ? unlockPrices[slot] : upgradePrices[ownedRank - 1];
}

/** Rank zero is the base game. Chance is an absolute probability, all other effects scale their own rule. */
export function rankEffect(id: VaultMultiplierOrChance, rank: number): number {
  switch (id) {
    case 'vip': return rank ? (10 + 2 * rank) / 100 : 0;
    case 'pickaxe': return rank === 14 ? .5 : rank ? (7 + 3 * rank) / 100 : 0;
    case 'hourglass': return hourglassMultipliers[rank];
    case 'remote': return (10 + rank) / 10;
    case 'tv': return rank ? (8 + 3 * rank) / 10 : 1;
    case 'piggy':
    case 'knife':
    case 'suitcase': return (5 + rank) / 5;
  }
}

export function openingRings(rank: number): BigNumber {
  return new BigNumber().set(openingGrants[rank]);
}

export function readVaultRanks(value: unknown): VaultRanks {
  const ranks: VaultRanks = {};
  if (!value || typeof value !== 'object') return ranks;
  for (const { id, maxRank } of vaultCards) {
    const rank: unknown = (value as Record<string, unknown>)[id];
    if (typeof rank === 'number' && Number.isInteger(rank) && rank > 0) ranks[id] = Math.min(rank, maxRank);
  }
  return ranks;
}
