import { venueEntry } from '../economy/VenueEntry';
import { remoteConfig } from '../../remote-config/RemoteConfig';
import { BigNumber } from '../../game-data/BigNumber';
import type { PlayerData } from '../../storage/PlayerSave';
import { levelForCity, levelForLegacyRun } from '../economy/Balance';
import type { DoorLevels } from '../economy/types';

export function savedCampaignLevel(data: Pick<PlayerData, 'levelIndex' | 'location'> & Partial<Pick<PlayerData, 'venueLayout' | 'earlyV9Wheel' | 'earlyGameEnabled'>>) {
  const select = data.venueLayout === 'previous' ? levelForLegacyRun : levelForCity;
  return select(data.levelIndex, data.location + 1, remoteConfig.difficulty(), data.earlyV9Wheel, data.earlyGameEnabled);
}

/** Start a new venue with its carried or migrated wheel. */
export function beginVenue(levelIndex: number, location: number, installedDoor?: Readonly<DoorLevels>, openingRings = BigNumber.ZERO, guestFareProgress = 0): Partial<PlayerData> {
  return venueEntry(levelIndex, location, Date.now(), installedDoor, openingRings, guestFareProgress);
}
