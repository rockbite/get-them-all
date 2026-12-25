import type { Container } from 'pixi.js';
import type { TicketPackStore } from '../platform/billing/TicketPackStore';
import type { RewardedAds } from '../app/RewardedAds';

export interface AdShop {
  tickets?: TicketPackStore;
  pass?: {visible(): boolean; open(source: Container): void};
  rewarded?: () => RewardedAds | undefined;
}
