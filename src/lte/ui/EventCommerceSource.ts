import { plural, t } from '../../localization';
import { castName } from '../content/skinText';
import { eventVenueLevel } from '../content/eventVenue';
import { stationName } from '../../game/stations/StationLayout';
import type { Container } from 'pixi.js';
import type { RewardedAds } from '../../app/RewardedAds';
import type { TicketPackStore } from '../../platform/billing/TicketPackStore';
import type { GemPackStore } from '../../platform/billing/GemPackStore';
import type { EventContent } from '../content/types';
import type { AwayCredit, BoxOpening, EventReadModel, EventReward } from '../economy/EventReadModel';

export type EventShopSection = 'boxes' | 'cards' | 'blue-cash' | 'time' | 'gems';
export type OfferKind = 'box' | 'pack' | 'time';
export interface CommerceEconomy {
  readonly model: EventReadModel;
  readonly content?: EventContent;
  claimTimedBox(): BoxOpening | null;
  buyStoreBox(id: string): BoxOpening | null;
  buyBlueCashPack(id: string): boolean;
  buyTimeForward(id: string): AwayCredit | null;
  buyShopCard(id: string): boolean;
  completeTrade(): boolean;
  skipTrade(): boolean;
  grantAdBoost(id: string): boolean;
  grantBlueCashAd(id: string): boolean;
}
export interface EventCommerceSource {
  economy: CommerceEconomy;
  instanceId: string;
  content?: EventContent;
  ads(): RewardedAds | undefined;
  store?: GemPackStore;
  ticketStore?: TicketPackStore;
  attachToPage?(page: Container): () => void;
  reveal(box: BoxOpening): void;
  fly?(reward: EventReward, source: Container): void;
  name?(id: string): string;
}
export function eventClock(seconds: number) {
  const whole = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(whole / 60);
  return (minutes >= 60 ? Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') : minutes) +
    ':' + String(whole % 60).padStart(2, '0');
}
export function durationName(seconds: number) {
  if (seconds % 3600) return t('{minutes} min', { minutes: seconds / 60 });
  const hours = seconds / 3600;
  return plural('{count} hour', '{count} hours', hours);
}
export function itemName(source: EventCommerceSource, id: string) {
  const content = source.content ?? source.economy.content;
  const manager = content?.managers.get(id);
  if (manager && content) return castName(content.skin, manager);
  const station = content?.venue.stations.find(s => s.businessId === id);
  if (station && content) return stationName(eventVenueLevel(content), station.slot);
  return source.name?.(id) ?? t('Station');
}
