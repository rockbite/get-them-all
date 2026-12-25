import type { SupportService } from '../platform/support/SupportService';
import type { TicketPackStore } from '../platform/billing/TicketPackStore';
import type { RewardedAds } from '../app/RewardedAds';
import type { AdBreakOffer } from './AdBreakDialog';

export interface HudPlatform {
  support?: Pick<SupportService, 'show' | 'markers'>;
  readonly detectedCountry?: string;
  rewarded?: RewardedAds;
  billing?: { restore(): Promise<void> } | null;
  ticketStore?: TicketPackStore;
  noAdsOffer?: AdBreakOffer & { visible(): boolean };
  tick?(dt: number): void;
  notifications?: { available: boolean; enabled: boolean; toggle(): Promise<unknown> } | null;
  privacyRequired?: boolean;
  openPrivacy?(): Promise<unknown>;
  showAdsDebugger?(): void;
}
