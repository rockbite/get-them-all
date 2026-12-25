import type { RvOffer } from '../../analytics/RvFunnel';
import type { RewardRequest } from '../../app/RewardedAds';
import type { GameSession } from '../GameSession';
import type { BalloonCurrency } from '../session/BalloonOffer';
import type { MiniQuote } from './MiniOfferPolicy';
import type { SupplyTarget } from './SupplyRunData';

export function balloonRvOffer(until: number, currency: BalloonCurrency): RvOffer {
  return { goal: 'balloon_offer', key: 'balloon_offer:' + until, type: currency };
}

export function miniRvOffer(quote: MiniQuote): RvOffer {
  return { goal: 'mini_offer', key: 'mini_offer:' + quote.id, type: quote.kind };
}

export function supplyRvOffer(target: SupplyTarget): RvOffer {
  return { goal: 'sandwich_offer', key: ['sandwich_offer', target.start, target.step, target.watched].join(':'), type: target.step };
}

export function dailyCashRvOffer(day: number): RvOffer {
  return { goal: 'daily_cash', key: 'daily_cash:' + day };
}

/** Identify the same expiring claim window that the UI presented, before playback or ticket redemption. */
export function campaignRvOffer(game: GameSession, request: RewardRequest): RvOffer | undefined {
  switch (request[0]) {
    case 'balloon-offer':
      if (game.balloonOfferUntil && game.balloonRewardAmount === request[1])
        return balloonRvOffer(game.balloonOfferUntil, game.balloonCurrency);
      return;
    case 'mini-offer': return miniRvOffer(request[1]);
    case 'sandwich-offer': return supplyRvOffer(request[1]);
    case 'daily-cash': return dailyCashRvOffer(request[1]);
  }
}
