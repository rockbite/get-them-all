import { BigNumber } from '../../game-data/BigNumber';
import itinerary from '../data/city-itinerary.json';
import { levelForCity, levels } from './Balance';
import { startingCredit } from './LevelDef';
import { keepInstalledDoor, wheelAfterLevel } from './WheelSteps';
import { questGemInterval, type QuestPayoutState } from './CampaignQuestPayouts';
import type { DoorLevels, RunSnapshot } from './types';

export function venueEntry(levelIndex: number, location: number, savedAt: number, installedDoor?: Readonly<DoorLevels>,
  openingRings = BigNumber.ZERO, guestFareProgress = 0) {
  const level = levelForCity(levelIndex, location + 1);
  const run: RunSnapshot = {
    stations: level.stations.map((_, i) => i === 0 ? 1 : 0), upgrades: [],
    ...(level.campaignBalance && { campaignBalance: structuredClone(level.campaignBalance) }),
    door: { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 },
  };
  if (guestFareProgress) run.guestFareProgress = guestFareProgress;
  if (installedDoor) {
    run.door = { ...installedDoor };
    keepInstalledDoor(level, run);
  }
  return {
    savedAt, rings: openingRings.toSaveString(), levelSpentRings: new BigNumber(), levelPeakRings: new BigNumber().set(openingRings),
    levelIndex, location, venueLayout: 'itinerary' as const, levelAdmitted: 0, run, stationCredit: startingCredit(level), plaza: undefined,
    questsClaimed: [], balloonOffer: undefined, haykBalloonArrival: undefined, offlineOffer: undefined, offlineBalance: undefined,
  };
}

interface Departure {
  location: number;
  levelIndex: number;
  earlyGameEnabled?: boolean;
  earlyV9Wheel?: boolean;
  run: RunSnapshot;
  questPayouts: QuestPayoutState;
  questCashFirst: boolean;
  questsClaimed: string[];
}

/** Number of ordinary claims on the skipped stretch, negative for a rewind. */
function claimsBetween(city: number, start: number, end: number) {
  let count = 0;
  for (let i = Math.min(start, end); i < Math.max(start, end); i++) {
    const venue = levelForCity(i, city);
    count += venue.quests?.length ?? venue.stations.length * (venue.starLevels.length + 1) - 1;
  }
  return start <= end ? count : -count;
}

export function questStateAtEntry(data: Departure, destination: number) {
  const city = data.location + 1;
  // Opening-city legacy rewards always start with gems. Later cities inherit the previous payout.
  const parityStart = data.location ? data.levelIndex : 0;
  const cashFirst = data.location ? data.questCashFirst : false;
  const questCashFirst = cashFirst !== Boolean(claimsBetween(city, parityStart, destination) % 2);
  const { fromVisit } = data.questPayouts;
  const firstCadenceIndex = fromVisit - (data.location * levels.length + 1);
  if (destination <= firstCadenceIndex) return { questCashFirst, questPayouts: { fromVisit, position: 0 } };

  // Restore this venue's entry carry first. Only the stretch skipped by this jump assumes full collection.
  const atEntry = data.questPayouts.position - (data.levelIndex >= firstCadenceIndex ? data.questsClaimed.length : 0);
  const skipped = claimsBetween(city, Math.max(firstCadenceIndex, data.levelIndex), destination);
  const position = (((atEntry + skipped) % questGemInterval) + questGemInterval) % questGemInterval;
  return { questCashFirst, questPayouts: { fromVisit, position } };
}

// The itinerary repeats, including the number of ordinary quests per stop.
export function questStateAtDestination(data: Departure, location: number, levelIndex: number) {
  if (location === data.location) return questStateAtEntry(data, levelIndex);
  const start = data.location * levels.length + data.levelIndex;
  const end = location * levels.length + levelIndex;
  const cadence = data.questPayouts.fromVisit - 1;
  const period = itinerary.length * levels.length;
  const totals = [0];
  for (let i = 0; i < Math.min(period, Math.max(start, end)); i++) {
    const index = i % levels.length;
    totals.push(totals[i] + claimsBetween(Math.floor(i / levels.length) + 1, index, index + 1));
  }
  const claims = (index: number) => Math.floor(index / period) * (totals[period] ?? 0) + totals[index % period];
  const entry = start >= cadence ? data.questPayouts.position - data.questsClaimed.length : 0;
  const delta = end <= cadence ? 0 : entry + claims(end) - claims(Math.max(start, cadence));
  return {
    questCashFirst: data.questCashFirst !== Boolean((claims(end) - claims(start)) % 2),
    questPayouts: { fromVisit: data.questPayouts.fromVisit, position: ((delta % questGemInterval) + questGemInterval) % questGemInterval },
  };
}

export function jumpDoor(data: Departure, levelIndex: number, location = data.location) {
  const city = location + 1;
  const completed = location > 0 || levelIndex > 0;
  const previousIndex = (levelIndex + levels.length - 1) % levels.length;
  const previousCity = levelIndex ? city : city - 1;
  let door = completed ? wheelAfterLevel({ ...data.run.door,
    gear: levelForCity(previousIndex, previousCity).door.gear.length }) : undefined;
  if (location === 0 && data.location === 0 && levelIndex === data.levelIndex + 1 && ((data.earlyGameEnabled && levelIndex <= 2)
    || (data.earlyV9Wheel && levelIndex === 1))) door = wheelAfterLevel(data.run.door, data);
  return door;
}
