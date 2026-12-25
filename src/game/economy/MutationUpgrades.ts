import { balanceAmount } from '../../game-data/balance/amount';
import { readCampaignMutationUpgrades, type CampaignMutationUpgrade } from '../../game-data/balance/campaignUpgrades';
import type { LevelDef, RunSnapshot, UpgradeDef } from './types';

export function mutationUpgrade(offer: CampaignMutationUpgrade): UpgradeDef {
  return { id: offer.id, price: balanceAmount(offer.gems), walkSpeed: offer.walkSpeed, gemOffer: { ...offer } };
}

/** Paid effects are saved with the receipt, even if a later launch ends or changes the experiment. */
export function retainMutationUpgrades(def: LevelDef, saved?: RunSnapshot): LevelDef {
  if (saved?.mutationUpgrades === undefined) return def;
  const offers = readCampaignMutationUpgrades(saved.mutationUpgrades);
  const venue = def.campaign && (def.campaign.displayedCity - 1) * 7 + def.campaign.levelIndex + 1;
  if (offers.some(offer => offer.campaignLevel !== venue || !saved.upgrades?.includes(offer.id)))
    throw Error('Saved mutation upgrades must be purchased in the current campaign level.');
  const ids = new Set(offers.map(offer => offer.id));
  return { ...def, upgrades: def.upgrades.filter(row => !ids.has(row.id)),
    retiredUpgrades: [...(def.retiredUpgrades ?? []).filter(row => !ids.has(row.id)), ...offers.map(mutationUpgrade)] };
}
