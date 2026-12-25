export const campaignRankUnlockLevel = 3;
export const globalRankUnlockCity = 3;
export const campaignPageSize = 25;
export const campaignRankLimit = 200;

export const campaignTabs = { location: 'Weekly', join: 'By Join Time', global: 'Global' } as const;
export type CampaignTab = keyof typeof campaignTabs;

export const campaignTabOrderKey = 'campaign_leaderboard_tabs';
export const defaultCampaignTabs: readonly CampaignTab[] = ['location', 'global'];

/** Remote Config lists the visible tabs in reading order. */
export function parseCampaignTabs(value: unknown): CampaignTab[] | undefined {
  if (typeof value !== 'string') return;
  const tabs = value.split(',').map(tab => tab.trim());
  if (!tabs.every((tab): tab is CampaignTab => Object.hasOwn(campaignTabs, tab))) return;
  if (new Set(tabs).size !== tabs.length) return;
  return tabs;
}

export interface CampaignStanding {
  id: string;
  place: number;
  level: number;
  stationRanks?: number; // Absent on servers that return whole levels only.
  points?: string;
  movement?: number;
  name: string;
  avatar: string;
  country?: string;
}
export interface CampaignRankPage {
  entries: CampaignStanding[];
  nearby?: CampaignStanding[];
  finalRank?: number;
  finalPending?: boolean;
  refreshAfterMs?: number;
  self?: CampaignStanding;
  snapshot: string;
  next: number | null;
}
