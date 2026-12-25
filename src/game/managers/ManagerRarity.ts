/** Published LTE balances encode these tiers as 0–3, in the same order as the card atlas. */
export const managerRarities = ['common', 'rare', 'epic', 'legendary'] as const;
export type ManagerRarity = typeof managerRarities[number];

export function eventManagerRarity(index: number): ManagerRarity {
  const rarity = managerRarities[index];
  if (!rarity) throw new RangeError('Invalid event manager rarity ' + index);
  return rarity;
}
