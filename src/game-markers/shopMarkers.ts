import type { GameSession } from '../game/GameSession';
import { nextDailyCashDay } from '../game/session/CampaignDailyCash';
import type { GameMarkerProvider } from './GameMarkerManager';

export const dailyCashMarker = 'shop:daily-cash';

/** Only the free daily cash raises the shop badge. The extra claim for an ad never does. */
export function shopMarkerProviders(game: Pick<GameSession, 'managerShopSectionsUnlocked' | 'inventory'>): GameMarkerProvider[] {
  return [{ id: dailyCashMarker, evaluate: ({ nowMs }) => ({
    count: Number(game.managerShopSectionsUnlocked && game.inventory.dailyCash.step(nowMs) === 'free'),
    nextRecheckAtMs: nextDailyCashDay(nowMs),
  }) }];
}
