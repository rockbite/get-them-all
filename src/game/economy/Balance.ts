import { activeBalance, bindBalance } from '../../game-data/balance/runtime';
import { mutationUpgrade } from './MutationUpgrades';
import { applyCampaignLevelBalance } from './CampaignLevelBalance';
import { BigNumber } from '../../game-data/BigNumber';
import { normalDifficulty } from '../../lte/contract/difficultyVariant';
import cityItinerary from '../data/city-itinerary.json';
import { campaignWheelPrices } from './WheelPrices';
import grammarFile from '../data/levels/grammar.json';
import level1 from '../data/levels/level-1.json';
import level2 from '../data/levels/level-2.json';
import level3 from '../data/levels/level-3.json';
import level4 from '../data/levels/level-4.json';
import level5 from '../data/levels/level-5.json';
import level6 from '../data/levels/level-6.json';
import level7 from '../data/levels/level-7.json';
import { cityPriceMultiplier, referenceDishValue, referenceFinishPrice, referenceRankPrice } from './EconomicReference';
import { readLevel } from './LevelDef';
import { campaignRestaurant, campaignShop, retiredCampaignUpgrades } from './ReferenceShop';
import { sixRouteId } from './CampaignRoutes';
import { type Grammar, type LevelDef } from './types';

for (const field of ['costGrowth', 'valueGrowth', 'unlockFactor'] as const) {
  const value: unknown = grammarFile[field];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`grammar.json: ${field} must be a finite number above 0`);
  }
}

/** The three original station constants, also used to reconstruct pre-campaign spending. */
export const grammar: Grammar = grammarFile;

const templates = [level1, level2, level3, level4, level5, level6, level7]
  .map((file, i) => readLevel(file, `level-${i + 1}.json`));
templates.forEach((level, i) => {
  if (templates.findIndex(other => other.id === level.id) !== i) throw new Error(`Level id "${level.id}" is used by two level files`);
});

/** The historical prices apply only to receipts missing from old saves. */
export const preCampaignLevels: readonly LevelDef[] = templates;

/** The map keeps seven stops per city. Absolute city prices continue growing after the map repeats. */
export function absoluteCampaignLevel(location: number, levelIndex: number) {
  return location * templates.length + levelIndex + 1;
}

export function campaignPosition(location: number, levelIndex: number) {
  if (!Number.isSafeInteger(location) || location < 0 || !templates[levelIndex]) throw new RangeError('Invalid campaign position');
  return {
    displayedCity: location + 1,
    mapCity: location % cityItinerary.length + 1,
    mapPass: Math.floor(location / cityItinerary.length) + 1,
    levelNumber: levelIndex + 1,
    absoluteLevel: absoluteCampaignLevel(location, levelIndex),
  };
}

// The six-station originals share the first six routes of the heliport fit.
const sixRoutes: LevelDef = {
  ...templates[5], id: sixRouteId, layoutId: 'heliport-six', stations: templates[5].stations.slice(0, 6),
};
const shapes = new Map([...templates, sixRoutes].map(level => [level.stations.length, level]));

/** Select the native venue first, then attach a transport layout with its station count and rank cap. */
function campaignLevel(levelIndex: number, displayedCity: number, sourceCity = displayedCity, difficulty = normalDifficulty, earlyV9Wheel = false, earlyGameEnabled = false): LevelDef {
  const multiplier = cityPriceMultiplier(displayedCity);
  const venue = campaignRestaurant(levelIndex, sourceCity);
  const base = shapes.get(venue.stationCount);
  if (!base || base.maxStationLevel !== venue.maxLevel) {
    throw new Error(`No campaign layout for ${venue.restaurant}: ${venue.stationCount} stations × ${venue.maxLevel} ranks`);
  }
  const layoutIndex = base === sixRoutes ? 5 : templates.indexOf(base);
  const priceFactor = new BigNumber().set(difficulty.priceMultiplier);
  const scaled = (value: number | BigNumber) => new BigNumber().set(value).mul(multiplier).mul(priceFactor);
  const { door } = campaignWheelPrices(displayedCity, levelIndex, earlyV9Wheel, earlyGameEnabled);
  const upgrades = campaignShop(venue.restaurant);
  const legacyVenue = campaignRestaurant(levelIndex, 1);
  const retired = venue.restaurant === legacyVenue.restaurant
    ? retiredCampaignUpgrades(levelIndex, templates[levelIndex].upgrades, upgrades) : [];
  const level: LevelDef = {
    ...base,
    ...((earlyV9Wheel || earlyGameEnabled) && displayedCity === 1 && levelIndex < 2 && { baseWalkSpeed: 1.3 }),
    campaign: { levelIndex, displayedCity, ...(layoutIndex !== levelIndex && { layoutIndex }), ...(difficulty !== normalDifficulty && { difficulty }) },
    referenceService: venue.service,
    stations: base.stations.map((station, i) => ({
      ...station, firstCost: referenceRankPrice(levelIndex, i, 1, displayedCity, new BigNumber(), difficulty),
      value: referenceDishValue(levelIndex, i, 1, new BigNumber()),
    })),
    upgrades: [...upgrades.map(upgrade => ({ ...upgrade, price: scaled(upgrade.price) })),
      ...activeBalance().campaignUpgrades.filter(offer => offer.campaignLevel === absoluteCampaignLevel(displayedCity - 1, levelIndex)).map(mutationUpgrade)],
    retiredUpgrades: retired.map(upgrade => ({ ...upgrade, price: scaled(upgrade.price) })),
    door,
    finishPrice: referenceFinishPrice(levelIndex, base.stations.length - 1, base.maxStationLevel, displayedCity, new BigNumber()).mul(priceFactor),
    quests: base.quests?.map(quest => {
      if (quest.type !== 'rings' && quest.type !== 'earn-rings') return quest;
      const value = quest.amount.includes('e') ? BigNumber.fromSaveString(quest.amount) : new BigNumber(quest.amount);
      return { ...quest, amount: value.mul(multiplier).toSaveString() };
    }),
  };
  return applyCampaignLevelBalance(level, activeBalance().campaignLevels.find(row =>
    row.campaignLevel === absoluteCampaignLevel(displayedCity - 1, levelIndex)));
}

export let levels: readonly LevelDef[] = templates.map((_, i) => campaignLevel(i, 1));

let v9OpeningLevels = levels.slice(0, 2).map((_, index) => campaignLevel(index, 1, 1, normalDifficulty, true));
let combinedOpeningLevels = levels.slice(0, 3).map((_, index) => campaignLevel(index, 1, 1, normalDifficulty, false, true));

export function levelForCity(levelIndex: number, displayedCity: number, difficulty = normalDifficulty, earlyV9Wheel = false, earlyGameEnabled = false): LevelDef {
  if (displayedCity === 1 && levels[levelIndex] && difficulty.priceMultiplier === 1 && !difficulty.smoothEarlyRanks) {
    return (earlyGameEnabled && combinedOpeningLevels[levelIndex]) || (earlyV9Wheel && v9OpeningLevels[levelIndex]) || levels[levelIndex];
  }
  return campaignLevel(levelIndex, displayedCity, displayedCity, difficulty, earlyV9Wheel, earlyGameEnabled);
}

/** Existing saves can finish the venue they entered under the seven repeating layouts. */
export function levelForLegacyRun(levelIndex: number, displayedCity: number, difficulty = normalDifficulty, earlyV9Wheel = false, earlyGameEnabled = false): LevelDef {
  return displayedCity === 1 ? levelForCity(levelIndex, displayedCity, difficulty, earlyV9Wheel, earlyGameEnabled) : campaignLevel(levelIndex, displayedCity, 1, difficulty);
}

// Rebuild all derived prices only at a launch boundary, after their dependencies refreshed.
bindBalance(() => {
  levels = templates.map((_, i) => campaignLevel(i, 1));
  v9OpeningLevels = levels.slice(0, 2).map((_, i) => campaignLevel(i, 1, 1, normalDifficulty, true));
  combinedOpeningLevels = levels.slice(0, 3).map((_, i) => campaignLevel(i, 1, 1, normalDifficulty, false, true));
});
