import type { BigNumber } from '../game-data/BigNumber';
import { campaignPosition } from '../game/economy/Balance';
import { savedCampaignLevel } from '../game/session/beginVenue';
import type { LevelDef } from '../game/economy/types';
import type { PlayerData } from '../storage/PlayerSave';
import { stationProgress } from './GameAnalyticsRegistry';
import { analyticsAmount } from './AnalyticsAmount';
import type { AnalyticsParams } from './RockbiteAnalytics';

/** The level reached on the player's entire route, including later visits to the same city. */
export const analyticsLevel = (data: Pick<PlayerData, 'levelIndex' | 'location'>) => campaignPosition(data.location, data.levelIndex).absoluteLevel;
export const analyticsLevelName = (level: number) => 'level_' + level;

/** What the context reads from the session: the save and the live wallet. */
export interface GameContextSource {
  data: Pick<PlayerData, 'levelIndex' | 'location' | 'gems' | 'adTickets'> & Partial<Pick<PlayerData, 'run' | 'openingCity' | 'venueLayout'>>;
  wallet: { readonly rings: BigNumber };
  readonly adTicketBalance?: BigNumber;
  readonly level?: LevelDef;
}

/** The campaign level and nonempty wallet balances at the time of the event. */
export function gameContext(game?: GameContextSource): AnalyticsParams {
  if (!game) return {};
  const rings = analyticsAmount(game.wallet.rings), wallet: Record<string, string> = {};
  if (rings > 0) wallet.rings = String(rings);
  if (game.data.gems.compareToNumber(0) > 0) {
    const gems = game.data.gems.toSaveString();
    wallet.gems = game.data.gems.compareToNumber(Number.MAX_SAFE_INTEGER) <= 0 ? String(analyticsAmount(game.data.gems)) : gems;
  }
  const tickets = game.adTicketBalance ?? game.data.adTickets;
  if (tickets.compareToNumber(0) > 0) {
    wallet.ad_tickets = tickets.compareToNumber(Number.MAX_SAFE_INTEGER) <= 0
      ? tickets.toIntegerString() : tickets.toSaveString();
  }
  const live = game.level;
  // While the victory card is open the persisted snapshot already belongs to the next stop.
  const venue = live?.campaign?.displayedCity === game.data.location + 1 && live.campaign.levelIndex === game.data.levelIndex
    ? live : savedCampaignLevel(game.data);
  return { level: analyticsLevel(game.data), rings, balance: JSON.stringify(wallet),
    ...(game.data.openingCity && { opening_city: game.data.openingCity.id, opening_city_source: game.data.openingCity.source }),
    ...(game.data.run && { venue_id: venue.id, ...stationProgress(game.data.run.stations, venue.maxStationLevel) }) };
}
