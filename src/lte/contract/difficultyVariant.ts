export const difficultyKey = 'difficulty_variant';
export type DifficultyVariant = { priceMultiplier: number; smoothEarlyRanks: boolean };
export const normalDifficulty: Readonly<DifficultyVariant> = { priceMultiplier: 1, smoothEarlyRanks: false };

export function isDifficultyVariant(value: unknown): value is DifficultyVariant {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { priceMultiplier, smoothEarlyRanks } = value as Partial<DifficultyVariant>;
  return typeof priceMultiplier === 'number' && Number.isFinite(priceMultiplier) &&
    priceMultiplier > 0 && typeof smoothEarlyRanks === 'boolean';
}
