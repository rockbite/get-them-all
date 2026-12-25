import { jumpDoor, questStateAtEntry } from '../economy/VenueEntry';
import type { PlayerData } from '../../storage/PlayerSave';
import type { TutorialProgress } from '../../tutorial/FirstVisitTutorial';
import { BigNumber } from '../../game-data/BigNumber';
import { campaignPosition, levels } from '../economy/Balance';
import { earnedVenueBoxes, grantCards, tutorialBoxCards, tutorialBoxVenue, venueReward, type VenueBox } from '../managers/ManagerEconomy';
import { beginVenue } from './beginVenue';

/** Stage the entry after clearing the earlier venues and collecting their ordinary quests. */
export function levelJumpEntry(data: PlayerData, levelIndex: number, openingRings = BigNumber.ZERO) {
  const { location } = data;
  const city = location + 1;
  const completed = campaignPosition(location, levelIndex).absoluteLevel - 1;
  const previouslyCleared = Math.max(data.debugClearedVenues ?? 0,
    campaignPosition(location, data.levelIndex).absoluteLevel - 1);
  const tutorials: TutorialProgress = {
    ...data.tutorials,
    revealed: completed ? ['upgrade-dock', 'station-hint', 'gems', 'general-upgrades'] : [],
    dismissed: completed ? ['station-hint'] : [],
  };
  // The live level-start rules handle quests, the income boost and the balloon.
  const inventory = { cash: new BigNumber().set(data.cash), managers: { ...data.managers } };
  const deferred = data.managerGiftBoxes.filter(box =>
    typeof box === 'number' && (location > 0 || data.legacyManagerBalance || tutorialBoxVenue[box] > levelIndex));
  const scripted: VenueBox[] = [];
  const ordinary: VenueBox[] = data.managerGiftBoxes.filter(box => typeof box !== 'number');
  const firstUnpaid = previouslyCleared - location * levels.length;
  for (let index = 0; index < levelIndex; index++) {
    const reward = venueReward(city, index, data.legacyManagerBalance);
    if (index >= firstUnpaid) {
      inventory.cash.add(reward.cash);
      if (!reward.tutorialBoxes) ordinary.push(...earnedVenueBoxes(city, index, !!data.legacyManagerBalance));
    }
    for (const box of reward.tutorialBoxes ?? []) {
      const cards = tutorialBoxCards[box];
      const pending = data.managerGiftBoxes.includes(box);
      if (!pending && cards.every(id => data.managers[id])) continue;
      if (index + 1 === levelIndex) scripted.push(box);
      else for (const id of cards) {
        if (pending || !data.managers[id]) grantCards(inventory, id, 1);
      }
    }
  }
  const door = jumpDoor(data, levelIndex);
  return {
    ...beginVenue(levelIndex, location, door, openingRings, data.run.guestFareProgress), ...inventory, tutorials, ...questStateAtEntry(data, levelIndex),
    managerGiftBoxes: [...scripted, ...deferred, ...ordinary], managerIntroPending: false,
    crankHintDone: completed > 0, debugEventsUnlocked: false, debugClearedVenues: Math.max(previouslyCleared, completed),
  };
}
