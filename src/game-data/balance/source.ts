import economy from '../../game/data/city-economy.json';
import shops from '../../game/data/reference-shop.json';
import wheel from '../../game/data/crowd-wheel-prices.json';
import earlyWheel from '../../game/data/v9-wheel-prices.json';
import authoredProgression from '../../game/data/progression.json';
import managers from '../../game/data/managers.json';
import minigames from '../../game/data/minigames.json';
import type { CampaignMutationUpgrade } from './campaignUpgrades';
import type { CampaignLevelBalance } from './campaignLevels';
const { interstitial: ads, campaignDifficulty: difficulty, campaignRewards: rewards, ...progression } = authoredProgression;

/** Explicit campaign balance manifest. Layouts, historical migrations, IAP and event packages retain their own authority. */
export const balanceManifest = {
  economy: 'city-economy.json', shops: 'reference-shop.json', wheel: 'crowd-wheel-prices.json',
  earlyWheel: 'v9-wheel-prices.json', progression: 'progression.json', managers: 'managers.json',
  ads: 'progression.json#interstitial', difficulty: 'progression.json#campaignDifficulty', rewards: 'progression.json#campaignRewards',
  campaignUpgrades: 'Additional venue-local gem upgrades (empty in the base game)',
  campaignLevels: 'Entry-scoped balance profiles for campaign levels 4–6 (empty in the base game)',
  puzzle: 'minigames.json#campaignBonus',
} as const;
export const bundledBalance = {
  economy, shops, wheel, earlyWheel, progression, managers,
  ads, difficulty, rewards,
  campaignUpgrades: [] as CampaignMutationUpgrade[],
  campaignLevels: [] as CampaignLevelBalance[],
  puzzle: minigames.campaignBonus,
};
export type BalanceData = typeof bundledBalance;
