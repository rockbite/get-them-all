import { BigNumber } from '../../game-data/BigNumber';
import tuning from '../data/crowd-balance.json';
import { preCampaignLevels } from './Balance';
import rankClocks from '../data/crowd-rank-clock.json';
import purchaseOrders from '../data/crowd-rank-order.json';
import { sixRouteId } from './CampaignRoutes';

export const crowdBalance: Readonly<typeof tuning> = tuning;

function peakInput(text: string): BigNumber {
  if (!/^[1-9]\d*$/.test(text)) throw new Error('Campaign peaks must be positive whole walker counts');
  return new BigNumber(text);
}

const first = peakInput(tuning.firstCityPeak);
const last = peakInput(tuning.lastCityPeak);
const { peakCity, levelsPerCity, firstLevelPeakShare, stepsPerLevel, staircaseBase } = tuning;
if (!Number.isSafeInteger(peakCity) || peakCity < 2 || levelsPerCity !== Object.keys(rankClocks).length
  || !Number.isSafeInteger(tuning.singleStationCap) || tuning.singleStationCap < 1
  || !Number.isSafeInteger(tuning.openingLoadUpgrades) || tuning.openingLoadUpgrades < 0
  || !(firstLevelPeakShare > 0 && firstLevelPeakShare < 1) || !Number.isSafeInteger(stepsPerLevel) || stepsPerLevel < 1
  || !Number.isFinite(staircaseBase) || staircaseBase <= 1 || last.compareTo(first) <= 0
  || !(tuning.maxPlateauLeadFraction >= 0 && tuning.maxPlateauLeadFraction < 1)
  || !Number.isFinite(tuning.maxPlateauLeadFraction) || tuning.maxPlateauLeadFraction < 0 || tuning.maxPlateauLeadFraction >= 1
  || !['reference-time', 'linear-ranks'].includes(tuning.progressClock)) {
  throw new Error('Invalid crowd-balance.json campaign settings');
}

// The middle city peaks are rounded to whole people. The largest relative city
// step is from city one to two, so its first level must already be a reset.
const spread = new BigNumber().set(last).sub(first);
const nextOpening = new BigNumber().set(spread).div(peakCity - 1).add(first).mul(firstLevelPeakShare).round();
if (spread.compareToNumber(peakCity - 1) < 0 || !nextOpening.lessThen(first)
  || new BigNumber().set(first).mul((1 - firstLevelPeakShare) / (levelsPerCity - 1)).compareToNumber(1) < 0) {
  throw new Error('Campaign settings must increase every level peak within a city and reset at the next city');
}

const stepFractions = Array.from({ length: stepsPerLevel + 1 }, (_, j) =>
  new BigNumber().set(staircaseBase).pow(j / stepsPerLevel).sub(1).div(staircaseBase - 1));

// The opening venue must be able to fund its own first purchase after a free dispatch.
/** Apply the physical limit when a single station supplies the venue. */
export function capForOpenStations(value: BigNumber, open: number) {
  return open === 1 && value.compareToNumber(tuning.singleStationCap) > 0 ? value.set(tuning.singleStationCap) : value;
}
const openingPeak = levelCrowdPeak(1, 1);
let previous = new BigNumber();
for (const fraction of stepFractions.slice(1)) {
  const next = new BigNumber().set(openingPeak).mul(fraction).round();
  if (!previous.lessThen(next)) throw new Error('Each crowd step must add at least one walker in the first venue');
  previous = next;
}

/** Absolute city and local level are both one-based. Each call returns a caller-owned amount. */
export function levelCrowdPeak(city: number, level: number): BigNumber {
  if (!Number.isSafeInteger(city) || city < 1 || !Number.isInteger(level) || level < 1 || level > levelsPerCity) {
    throw new Error('Crowd target requires a positive city and an authored level');
  }
  const finish = city >= peakCity ? new BigNumber().set(last) :
    new BigNumber().set(last).sub(first).mul(city - 1).div(peakCity - 1).add(first);
  if (level === levelsPerCity) return finish.round();
  return capForOpenStations(finish.mul(firstLevelPeakShare + (1 - firstLevelPeakShare) * (level - 1) / (levelsPerCity - 1)).round(), preCampaignLevels[level - 1].stations.length);
}

export function crowdAtStep(peak: BigNumber, step: number): BigNumber {
  if (!Number.isInteger(step) || step < 0 || step > stepsPerLevel) throw new RangeError('Invalid crowd step');
  const value = new BigNumber().set(peak);
  if (step === stepsPerLevel) return value;
  return value.mul(stepFractions[step]).round();
}

/** Producing state. Empty level entry is separately represented by step zero. */
export function stationCrowdStep(progress: number): number {
  if (!Number.isFinite(progress) || progress < 0 || progress > 1) throw new RangeError('Invalid rank/time fraction');
  return Math.max(1, Math.min(stepsPerLevel, Math.floor((stepsPerLevel + 1) * progress)));
}

// At each measured heliport time, count only purchases on the six routes in this layout.
const clocks: Readonly<Record<string, readonly number[]>> = {
  ...rankClocks,
  [sixRouteId]: rankClocks['level-6'].map(time => purchaseOrders['level-6'].slice(0, time).replaceAll('g', '').length),
};
const referenceRanks: Readonly<Record<string, number>> = {
  ...Object.fromEntries(Object.entries(purchaseOrders).map(([id, order]) => [id, order.length])),
  [sixRouteId]: purchaseOrders['level-6'].replaceAll('g', '').length,
};

const calibrated = new Map<string, { availableRanks: number; thresholds: number[] }>();

/** Each threshold spends a different station rank. Requantize the reference clock if the
 * number of designed steps changes, reserving one purchase for each remaining step. */
function rankThresholds(levelId: string, availableRanks: number): number[] {
  const cached = calibrated.get(levelId);
  if (cached?.availableRanks === availableRanks) return cached.thresholds;
  if (stepsPerLevel > availableRanks + 1) throw new Error('More crowd steps than available purchase states for ' + levelId);
  const source = clocks[levelId], originalRanks = referenceRanks[levelId];
  const timed = tuning.progressClock === 'reference-time';
  if (timed && (!source?.length || source[0] !== 0 || source.some((v, i) =>
    !Number.isInteger(v) || v < 0 || v > originalRanks || (i > 0 && source[i - 1] >= v)))) {
    throw new Error('Invalid reference rank clock for ' + levelId);
  }
  // A lower mutation cap keeps the reference clock's progress fractions, with distinct purchase thresholds.
  const anchors = timed && availableRanks !== originalRanks ? source.map(rank => rank * availableRanks / originalRanks) : source;
  const thresholds = [0];
  for (let step = 2; step <= stepsPerLevel; step++) {
    const time = step / (stepsPerLevel + 1);
    let rank = Math.ceil(time * availableRanks);
    if (timed && stepsPerLevel === anchors.length) {
      rank = Math.ceil(anchors[step - 1]);
    } else if (timed) {
      // The free positive step begins at time zero. The next reference step
      // starts at 2/(n+1), and the final purchased rank marks time one.
      const position = time * (anchors.length + 1);
      const upper = Math.max(2, Math.min(anchors.length + 1, Math.ceil(position)));
      const lowerTime = upper === 2 ? 0 : upper - 1;
      const lowerRank = anchors[upper - 2];
      const upperRank = upper > anchors.length ? availableRanks : anchors[upper - 1];
      rank = Math.ceil(lowerRank + (upperRank - lowerRank) * (position - lowerTime) / (upper - lowerTime));
    }
    thresholds.push(Math.max(thresholds[thresholds.length - 1] + 1, Math.min(rank, availableRanks - (stepsPerLevel - step))));
  }
  calibrated.set(levelId, { availableRanks, thresholds });
  return thresholds;
}

export function calibratedCrowdStep(levelId: string, purchasedRanks: number, availableRanks: number): number {
  if (!Number.isSafeInteger(availableRanks) || availableRanks < 1 || !Number.isSafeInteger(purchasedRanks)
    || purchasedRanks < 0 || purchasedRanks > availableRanks) throw new RangeError('Invalid purchased station ranks');
  const thresholds = rankThresholds(levelId, availableRanks);
  let reached = 1;
  while (reached < thresholds.length && purchasedRanks >= thresholds[reached]) reached++;
  return reached;
}
