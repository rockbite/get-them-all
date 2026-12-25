import { balanceAmount } from '../../game-data/balance/amount';
import { readCampaignLevelBalances, type CampaignLevelBalance } from '../../game-data/balance/campaignLevels';
import { BigNumber } from '../../game-data/BigNumber';
import { cityPriceMultiplier } from './EconomicReference';
import type { LevelDef, RunSnapshot } from './types';

/** Keep the baseline definition available for runs entered before this structural mutation. */
export function applyCampaignLevelBalance(base: LevelDef, rules?: CampaignLevelBalance): LevelDef {
  if (rules === undefined) return base;
  const profile = readCampaignLevelBalances([rules])[0];
  const campaign = base.campaign;
  if (!campaign || (campaign.displayedCity - 1) * 7 + campaign.levelIndex + 1 !== profile.campaignLevel)
    throw Error('Campaign balance profile belongs to a different level.');
  const scale = cityPriceMultiplier(campaign.displayedCity).mul(new BigNumber().set(campaign.difficulty?.priceMultiplier ?? 1));
  const removed = new Set(profile.removedUpgrades);
  const prices = new Map(profile.upgradePrices?.map(row => [row.id, row.price]));
  const profits = new Map(profile.upgradeProfits?.map(row => [row.id, row.value]));
  return { ...base, baseCampaignLevel: base, campaignBalance: profile,
    maxStationLevel: profile.maxStationLevel,
    starLevels: base.starLevels.filter(rank => rank <= profile.maxStationLevel),
    stations: base.stations.map(station => ({ ...station,
      stars: station.stars.filter((_, i) => base.starLevels[i] <= profile.maxStationLevel) })),
    finishPrice: balanceAmount(profile.finishPrice).mul(scale),
    upgrades: [...base.upgrades.filter(row => !removed.has(row.id)).map(row => {
      const price = prices.get(row.id), value = profits.get(row.id);
      return price === undefined && value === undefined ? row : { ...row,
        ...(price !== undefined && { price: balanceAmount(price).mul(scale) }), ...(value !== undefined && { value }) };
    }),
      ...profile.productionUpgrades.map(row => ({ ...row, price: balanceAmount(row.price).mul(scale) }))],
    retiredUpgrades: base.retiredUpgrades?.filter(row => !removed.has(row.id)),
  };
}

/** Missing profile is the pre-feature/baseline save format, never permission to lower saved ranks. */
export function retainCampaignLevelBalance(def: LevelDef, saved?: RunSnapshot): LevelDef {
  if (!def.campaign || !saved) return def;
  return applyCampaignLevelBalance(def.baseCampaignLevel ?? def, saved.campaignBalance);
}
