import type { AnalyticsParams } from './RockbiteAnalytics';
import type { RvAttempt } from './RvFunnel';

export interface AdAttempt {
  id: string;
  placement: string;
  time: number;
  context: AnalyticsParams;
  env?: string;
  revenue?: number;
  funnel?: RvAttempt;
  funnelStarted?: boolean;
}

export interface InterstitialEvent {
  readonly name: 'it_start' | 'it_finish';
  readonly attempt: AdAttempt;
  readonly placementType: string;
}

