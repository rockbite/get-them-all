import type { LegacyTicketWallet } from './LegacyTicketWallet';
import type { GameSession } from '../game/GameSession';
import { BigNumber } from '../game-data/BigNumber';
import { uniqueId } from '../platform/UniqueId';
import type { RvFunnel } from '../analytics/RvFunnel';
import { hasAdTicket, redeemEventAdTicket, timedRvOffer, type RewardedAds, type RewardRequest } from './RewardedAds';

/** All placements choose their payment method here, including those hosted inside an event. */
export function ticketedRewardedAds(game: GameSession, getVideo: () => RewardedAds | undefined, legacy?: LegacyTicketWallet,
  activeFunnel?: () => RvFunnel | undefined): RewardedAds {
  let presenting = false;
  const ads: RewardedAds = {
    get ticketBalance() { return game.adTicketBalance; },
    observe(action, offer) { activeFunnel?.()?.observe(action, offer); },
    isReady(placement, videoOnly) {
      return !presenting && ((!videoOnly && placement !== 'sandwich-offer' && placement !== 'puzzle-replay' && hasAdTicket(ads)) || !!getVideo()?.isReady(placement));
    },
    async show(...request) {
      if (presenting) return 'unavailable';
      presenting = true;
      try { return await present(...request); }
      finally { presenting = false; }
    },
  };
  function present(...request: RewardRequest): ReturnType<RewardedAds['show']> | 'granted' | 'unavailable' {
    if (request[0] === 'sandwich-offer' || request[0] === 'puzzle-replay') {
      const video = getVideo();
      return video?.isReady(request[0]) ? video.show(...request) : 'unavailable';
    }
    const instance = request[0] === 'event-package-action' && typeof request[2] === 'object' ? request[2].instance : request[2];
    const videoOnly = request[0] === 'event-package-action' && instance !== undefined && request[3] !== 'allow-ticket';
    if (videoOnly || !hasAdTicket(ads)) {
      const video = getVideo();
      if (!video?.isReady(request[0])) return 'unavailable';
      if (request[0] === 'event-package-action' && request[3]) return video.show(request[0], request[1], request[2]);
      return video.show(...request);
    }
    const funnel = activeFunnel?.();
    const opportunity = funnel?.opportunity(timedRvOffer(game, request));
    if (game.data.adTickets.compareToNumber(1) >= 0) {
      const before = opportunity && new BigNumber().set(game.data.adTickets);
      const result = deliver('ticket:' + uniqueId(), false, request);
      // A previously fulfilled event quote can acknowledge a replay without spending a ticket.
      if (result === 'granted' && before && game.data.adTickets.lessThen(before)) funnel?.skipped(opportunity);
      return result;
    }
    const occurrenceId = typeof request[1] === 'string' ? request[1] : undefined;
    return legacy?.redeem(occurrenceId, id => {
      const granted = deliver(id, true, request) === 'granted';
      if (granted) funnel?.skipped(opportunity);
      return granted;
    })
      .then(ok => {
        // The wallet can also confirm a committed save after the grant callback threw.
        if (ok) funnel?.skipped(opportunity);
        return ok ? 'granted' : 'unavailable';
      }, () => 'unavailable') ?? 'unavailable';
  }
  function deliver(id: string, reserved: boolean, request: RewardRequest) {
    switch (request[0]) {
      case 'sandwich-offer': throw Error('Supply Run requires a rewarded video');
      case 'puzzle-replay': throw Error('Puzzle replay requires a rewarded video');
      case 'event-away-earnings':
      case 'event-mini-offer':
      case 'event-balloon':
      case 'event-package-action':
        return redeemEventAdTicket(request[1], request[0], id, reserved, request[2]) ? 'granted' : 'unavailable';
      case 'event-income-boost':
      case 'event-blue-cash':
        return redeemEventAdTicket(request[1], request[0], id, reserved) ? 'granted' : 'unavailable';
      default:
        return (reserved ? game.redeemReservedAdTicket(id, ...request) : game.redeemAdTicket(id, ...request))
          ? 'granted' : 'unavailable';
    }
  }
  return ads;
}
