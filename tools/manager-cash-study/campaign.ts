import { BigNumber } from '../../src/game-data/BigNumber';
import cities from '../../src/game/data/city-itinerary.json';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { campaignQuestCash, firstCadenceVisit, questGemInterval } from '../../src/game/economy/CampaignQuestPayouts';
import { ordinaryQuestCash, venueReward } from '../../src/game/managers/ManagerEconomy';

export const mapCities = cities.length;

export interface CampaignVisit {
  day: number;
  elapsedDays: number;
  city: number;
  venue: number;
  boxes: number;
  questCash: BigNumber;
  finishCash: BigNumber;
  gems: BigNumber;
  availableClaims: number;
  ordinaryClaims: number;
  scriptedBoxes: number;
  stars: number;
}

interface CampaignPace {
  days: number;
  daysPerCity?: number;
  firstCityDays?: number;
  repeat?: boolean;
  claimPolicy?: 'full' | 'finish-column';
}

// Relative time to the last station rank in each venue, from the reference
// buyer in docs/eatventure-plan/crowd-pacing.md. The caller sets city duration.
const venueSeconds = [112.51, 639.58, 2221.44, 6313.47, 8920.39, 20862.54, 27150.61];
const citySeconds = venueSeconds.reduce((total, seconds) => total + seconds, 0);

/** Book each venue's receipts when it finishes. The finish-column policy takes
 * only prior ordinary quests on the track containing the final claim. */
export function campaignTimeline({ days, firstCityDays = 1, daysPerCity = 2, repeat = true, claimPolicy = 'full' }: CampaignPace): CampaignVisit[] {
  if (!Number.isFinite(days) || days < 0 || !Number.isFinite(firstCityDays) || firstCityDays <= 0 ||
    !Number.isFinite(daysPerCity) || daysPerCity <= 0) throw new RangeError('Invalid campaign duration');
  const visits: CampaignVisit[] = [];
  let introClaims = 0;
  let cadencePosition = 0;
  for (let city = 1; repeat || city <= mapCities; city++) {
    const start = city === 1 ? 0 : firstCityDays + (city - 2) * daysPerCity;
    if (start >= days) break;
    const duration = city === 1 ? firstCityDays : daysPerCity;
    let seconds = 0;
    for (let venue = 0; venue < levels.length; venue++) {
      seconds += venueSeconds[venue];
      const elapsedDays = start + duration * (seconds / citySeconds);
      if (elapsedDays > days) return visits;
      const level = levelForCity(venue, city);
      const stars = level.starLevels.length * level.stations.length;
      const availableClaims = level.quests?.length ?? stars + level.stations.length - 1;
      const finishTrack = availableClaims % level.questsShown;
      const intro = (city - 1) * levels.length + venue + 1 < firstCadenceVisit;
      let ordinaryClaims = 0, gemClaims = 0;
      for (let index = 0; index < availableClaims; index++) {
        if (claimPolicy === 'finish-column' && index % level.questsShown !== finishTrack) continue;
        ordinaryClaims++;
        if (intro && index % 2 === introClaims % 2) gemClaims++;
      }
      if (intro) {
        // Quest zero pays a gem on a fresh save. Venue completion carries parity.
        introClaims += ordinaryClaims;
      } else {
        const position = cadencePosition + ordinaryClaims;
        gemClaims = Math.floor(position / questGemInterval);
        cadencePosition = position % questGemInterval;
      }
      const reward = venueReward(city, venue);
      visits.push({
        day: Math.ceil(elapsedDays), elapsedDays, city, venue, boxes: reward.boxes,
        scriptedBoxes: reward.tutorialBoxes?.length ?? 0, availableClaims, ordinaryClaims, stars,
        questCash: new BigNumber().set(intro ? ordinaryQuestCash : campaignQuestCash).mul(new BigNumber().set(ordinaryClaims - gemClaims)).round(),
        finishCash: reward.cash, gems: new BigNumber().set(stars).add(new BigNumber().set(gemClaims)).round(),
      });
    }
  }
  return visits;
}
