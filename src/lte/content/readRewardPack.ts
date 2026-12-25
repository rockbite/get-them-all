import { packSchema } from './documents';
import type { RewardPackDoc } from './types';
export function readRewardPack(input: unknown): RewardPackDoc {
  return packSchema.parse(input);
}
