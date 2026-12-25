import shops from '../../game/data/reference-shop.json';
import itinerary from '../../game/data/reference-itinerary.json';
import economy from '../../game/data/city-economy.json';
import { BigNumber } from '../BigNumber';
import { balanceAmount } from './amount';

/** Entry-scoped rules for the opening city's levels 4–6. Prices are unscaled ring amounts. */
export interface CampaignLevelBalance {
  campaignLevel: number;
  maxStationLevel: number;
  rankGrowth: number[];
  finishPrice: string;
  removedUpgrades: string[];
  productionUpgrades: { id: string; station: string; price: string; cookSpeedIncrease: number }[];
  /** Existing ring-shop rows only; omitted by profiles saved before price overrides were supported. */
  upgradePrices?: { id: string; price: string }[];
  /** Override the multiplier of an existing station-local profit purchase, keeping its identity. */
  upgradeProfits?: { id: string; value: number }[];
}

function positiveAmount(value: unknown) {
  if (typeof value !== 'string') throw Error('Campaign level prices must be lossless decimal strings.');
  const amount = balanceAmount(value);
  if (amount.compareTo(BigNumber.ZERO) <= 0) throw Error('Campaign level prices must be positive.');
  return amount.toSaveString();
}

/** Validate structure and source references before compilation, activation or restoring a saved profile. */
export function readCampaignLevelBalances(value: unknown): CampaignLevelBalance[] {
  if (!Array.isArray(value) || value.length > 3) throw Error('Campaign level balances require at most three entries.');
  const levels = new Set<number>(), ids = new Set<string>();
  return value.map(row => {
    if (!row || typeof row !== 'object' || Object.keys(row).filter(key => key !== 'upgradePrices' && key !== 'upgradeProfits').sort().join() !==
        'campaignLevel,finishPrice,maxStationLevel,productionUpgrades,rankGrowth,removedUpgrades' ||
        !Number.isInteger(row.campaignLevel) || row.campaignLevel < 4 || row.campaignLevel > 6 || levels.has(row.campaignLevel))
      throw Error('Campaign level balances must uniquely target levels 4, 5 or 6.');
    levels.add(row.campaignLevel);
    const shop = shops.find(shop => shop.restaurant === itinerary[0][row.campaignLevel - 1])!;
    if (!Number.isInteger(row.maxStationLevel) || row.maxStationLevel < 25 || row.maxStationLevel > shop.maxLevel ||
        !economy.tierLevels.includes(row.maxStationLevel) || !Array.isArray(row.rankGrowth) ||
        row.rankGrowth.length !== shop.service.stationSlots.length || row.rankGrowth.some((growth: unknown) =>
          typeof growth !== 'number' || !Number.isFinite(growth) || Math.fround(growth) <= 1 || growth > 2))
      throw Error('Invalid campaign station cap or cost growth.');
    if (!Array.isArray(row.removedUpgrades) || new Set(row.removedUpgrades).size !== row.removedUpgrades.length ||
        row.removedUpgrades.some((id: unknown) => !shop.upgrades.some(upgrade => upgrade.id === id &&
          ((upgrade.station && upgrade.value) || upgrade.walkSpeedIncrease))))
      throw Error('Only existing local-profit or walking-speed upgrades can be removed.');
    if (!Array.isArray(row.productionUpgrades) || row.productionUpgrades.length > 16)
      throw Error('Too many campaign production upgrades.');
    const productionUpgrades = row.productionUpgrades.map((offer: CampaignLevelBalance['productionUpgrades'][number]) => {
      if (!offer || typeof offer !== 'object' || Object.keys(offer).sort().join() !== 'cookSpeedIncrease,id,price,station' ||
          typeof offer.id !== 'string' || !/^mutation-production-[a-z0-9][a-z0-9-]{0,48}$/.test(offer.id) || ids.has(offer.id) ||
          typeof offer.station !== 'string' || !shop.upgrades.some(upgrade => upgrade.station === offer.station) ||
          typeof offer.cookSpeedIncrease !== 'number' || !Number.isFinite(offer.cookSpeedIncrease) ||
          offer.cookSpeedIncrease <= 0 || offer.cookSpeedIncrease > 64)
        throw Error('Invalid campaign production upgrade.');
      ids.add(offer.id);
      return { ...offer, price: positiveAmount(offer.price) };
    });
    let upgradePrices: CampaignLevelBalance['upgradePrices'];
    if (Object.hasOwn(row, 'upgradePrices')) {
      if (!Array.isArray(row.upgradePrices) || row.upgradePrices.length > shop.upgrades.length)
        throw Error('Campaign upgrade prices must refer to existing shop rows.');
      const priced = new Set<string>();
      upgradePrices = row.upgradePrices.map((offer: { id: string; price: string }) => {
        if (!offer || typeof offer !== 'object' || Object.keys(offer).sort().join() !== 'id,price' ||
            typeof offer.id !== 'string' || priced.has(offer.id) || row.removedUpgrades.includes(offer.id) ||
            !shop.upgrades.some(upgrade => upgrade.id === offer.id))
          throw Error('Campaign upgrade prices must uniquely target offered shop rows.');
        priced.add(offer.id);
        return { id: offer.id, price: positiveAmount(offer.price) };
      });
    }
    let upgradeProfits: CampaignLevelBalance['upgradeProfits'];
    if (Object.hasOwn(row, 'upgradeProfits')) {
      if (!Array.isArray(row.upgradeProfits) || row.upgradeProfits.length > shop.upgrades.length)
        throw Error('Campaign profit overrides must refer to existing local-profit rows.');
      const changed = new Set<string>();
      upgradeProfits = row.upgradeProfits.map((offer: { id: string; value: number }) => {
        if (!offer || typeof offer !== 'object' || Object.keys(offer).sort().join() !== 'id,value' ||
            typeof offer.id !== 'string' || changed.has(offer.id) || row.removedUpgrades.includes(offer.id) ||
            !shop.upgrades.some(upgrade => upgrade.id === offer.id && upgrade.station && upgrade.value) ||
            typeof offer.value !== 'number' || !Number.isFinite(offer.value) || offer.value <= 1 || offer.value > 100)
          throw Error('Campaign profit overrides require unique offered local-profit rows and multipliers above 1 through 100.');
        changed.add(offer.id);
        return { id: offer.id, value: offer.value };
      });
    }
    return { campaignLevel: row.campaignLevel, maxStationLevel: row.maxStationLevel, rankGrowth: [...row.rankGrowth],
      finishPrice: positiveAmount(row.finishPrice), removedUpgrades: [...row.removedUpgrades], productionUpgrades,
      ...(upgradePrices !== undefined && { upgradePrices }), ...(upgradeProfits !== undefined && { upgradeProfits }) };
  });
}
