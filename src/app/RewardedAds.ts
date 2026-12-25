import type { MiniQuote, SuperDoorQuote } from '../game/offers/MiniOfferPolicy';
import type { DailyRerollTarget } from '../game/session/CampaignDailyQuests';
import type { SupplyTarget } from '../game/offers/SupplyRunData';
import type { BigNumber } from '../game-data/BigNumber';
import type { RvOffer } from '../analytics/RvFunnel';
import type { GameSession } from '../game/GameSession';
import { campaignRvOffer } from '../game/offers/CampaignRvOffers';

export const eventAdPlacements = ['event-mini-offer', 'event-income-boost', 'event-blue-cash', 'event-package-action', 'event-balloon', 'event-away-earnings'] as const;
export type EventAdPlacement = typeof eventAdPlacements[number];
/** Binds a delayed reward to the event report and base amount shown at checkout. */
export interface EventAwayQuote { reportId: string; rings: string }
export interface PackageActionTarget { skinHash: string; instance?: number }
export type EventAdTarget = number | EventAwayQuote | SuperDoorQuote | PackageActionTarget;
export type EventAdHandler = (instanceId: string, placement: EventAdPlacement, grantId: string, target?: EventAdTarget) => boolean | Promise<boolean>;
type EventTicketHandler = (instanceId: string, placement: EventAdPlacement, grantId: string, reserved?: boolean, target?: EventAdTarget) => boolean;
let eventHandler: EventAdHandler | undefined;
let eventTicketHandler: EventTicketHandler | undefined;
const bindingListeners = new Set<() => void>();

export function bindEventAdRewards(handler: EventAdHandler, tickets?: EventTicketHandler) {
  eventHandler = handler;
  eventTicketHandler = tickets;
  for (const listener of bindingListeners) listener();
  return () => {
    if (eventHandler === handler) {
      eventHandler = undefined;
      eventTicketHandler = undefined;
    }
  };
}

export function observeEventAdBinding(listener: () => void) {
  bindingListeners.add(listener);
  if (eventHandler) listener();
  return () => { bindingListeners.delete(listener); };
}

export function deliverEventAd(instanceId: string, placement: EventAdPlacement, grantId: string, target?: EventAdTarget) {
  if (!eventHandler) throw new Error('Event reward host is loading');
  return eventHandler(instanceId, placement, grantId, target);
}

export function redeemEventAdTicket(instanceId: string, placement: EventAdPlacement, grantId: string, reserved = false, target?: EventAdTarget) {
  return eventTicketHandler?.(instanceId, placement, grantId, reserved, target) ?? false;
}

export interface UpgradeTarget { venue: number; id: string }
export type RewardedPlacement = 'daily-quest-reroll' | 'mini-offer' | 'sandwich-offer' | 'puzzle-replay' | 'immediate-upgrade' | EventAdPlacement | 'away-earnings' | 'income-boost' | 'balloon-offer' | 'daily-cash';

/** The daily cash request carries the claim day the video was started for. */
export type CampaignRewardRequest = [placement: 'daily-quest-reroll', target: DailyRerollTarget] | [placement: 'mini-offer', quote: MiniQuote] | [placement: 'immediate-upgrade', target: UpgradeTarget] | [placement: 'balloon-offer', amount: BigNumber] | [placement: 'daily-cash', day: number] | [placement: 'away-earnings' | 'income-boost'];
export type RewardRequest = [placement: 'puzzle-replay', puzzleId: number] | [placement: 'sandwich-offer', target: SupplyTarget] | CampaignRewardRequest | [placement: Exclude<EventAdPlacement, 'event-mini-offer' | 'event-balloon' | 'event-away-earnings' | 'event-package-action'>, instanceId: string] | [placement: 'event-package-action', instanceId: string, actionInstance?: number | PackageActionTarget, tickets?: 'allow-ticket'] | [placement: 'event-mini-offer', instanceId: string, quote: SuperDoorQuote] | [placement: 'event-balloon', instanceId: string, offerUntil: number] | [placement: 'event-away-earnings', instanceId: string, quote: EventAwayQuote];

/** 'rewarded' tells the caller to apply the reward. 'granted' means the provider already applied it. */
export interface RewardedAds {
  readonly ticketBalance?: BigNumber;
  observe?(action: 'available' | 'opened', offer: RvOffer): void;
  isReady(placement: RewardedPlacement, videoOnly?: boolean): boolean;
  /** The balloon amount is the session's quote for the balloon being claimed. */
  show(...request: RewardRequest): Promise<'rewarded' | 'granted' | 'dismissed' | 'unavailable'>;
}

export function hasAdTicket(ads?: RewardedAds) {
  const balance = ads?.ticketBalance;
  return !!balance && balance.compareToNumber(1) >= 0;
}

type TimedEventRequest = Extract<RewardRequest, [placement: 'event-balloon' | 'event-mini-offer', ...unknown[]]>;

export function eventRvOffer(request: TimedEventRequest): RvOffer;
export function eventRvOffer(request: RewardRequest): RvOffer | undefined;
export function eventRvOffer(request: RewardRequest): RvOffer | undefined {
  switch (request[0]) {
    case 'event-balloon':
      return { goal: 'event_balloon', key: `${request[1]}:${request[2]}` };
    case 'event-mini-offer': {
      const [, occurrence, quote] = request;
      return { goal: 'event_mini_offer', key: `${occurrence}:${quote.id}`, type: quote.kind };
    }
  }
}

export function timedRvOffer(game: GameSession, request: RewardRequest): RvOffer | undefined {
  return campaignRvOffer(game, request) ?? eventRvOffer(request);
}

export const webRewardedAds: RewardedAds = {
  isReady: () => true,
  show: async () => 'rewarded',
};

/** Supply Run counts actual earned callbacks on the public web build. */
export function webVideoProvider(placement: RewardedPlacement, playtest: boolean, provider?: RewardedAds) {
  if ((placement === 'sandwich-offer' || placement === 'puzzle-replay' || placement === 'mini-offer' || placement === 'event-mini-offer') && !playtest) return provider;
  return provider ?? webRewardedAds;
}

declare global {
  interface Window { getThemOutRewardedAds?: RewardedAds }
}
