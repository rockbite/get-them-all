import { venueEntry } from '../../../src/game/economy/VenueEntry';
import { firstCadenceVisit } from '../../../src/game/economy/CampaignQuestPayouts';
import type { Campaign } from './data/save';

export function openingCampaign(at: number): Campaign {
  return { ...venueEntry(0, 0, at), version: 3, wheelCatalog: 1, legacyGateMigration: 1, levelPeakRings: '0', levelSpentRings: '0',
    cash: '0', gems: '0', adTickets: '0', managers: {}, tutorials: { revealed: [], dismissed: [] },
    stationCreditUnit: 'passengers', questCashFirst: false, questPayouts: { fromVisit: firstCadenceVisit, position: 0 } };
}
