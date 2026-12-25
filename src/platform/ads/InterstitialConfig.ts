import balance from '../../game/data/progression.json';
export const interstitialPolicyKey = 'interstitial_policy';

export const defaultInterstitialConfig = balance.interstitial;
export type InterstitialConfig = typeof defaultInterstitialConfig;
export type InterstitialTrigger = keyof InterstitialConfig['triggers'];

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function duration(value: unknown, fallback: number, max = Number.MAX_SAFE_INTEGER / 1000) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : fallback;
}
function flag(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

export function parseInterstitialConfig(text: string): InterstitialConfig {
  const defaults = defaultInterstitialConfig;
  let root: Record<string, unknown>;
  try { root = fields(JSON.parse(text)); } catch { return defaults; }
  const start = fields(root.start), timers = fields(root.cooldowns), grace = fields(root.sessionGrace);
  const switches = fields(root.triggers), triggers = { ...defaults.triggers };
  for (const key of Object.keys(triggers) as InterstitialTrigger[]) triggers[key] = flag(switches[key], triggers[key]);
  const venue = start.campaignVenue;
  return {
    start: {
      campaignVenue: typeof venue === 'number' && Number.isSafeInteger(venue) && venue >= 1 ? venue : defaults.start.campaignVenue,
      stationProgressPercent: duration(start.stationProgressPercent, defaults.start.stationProgressPercent, 100),
    },
    triggers,
    cooldowns: {
      afterInterstitialSeconds: duration(timers.afterInterstitialSeconds, defaults.cooldowns.afterInterstitialSeconds),
      afterRewardedAdSeconds: duration(timers.afterRewardedAdSeconds, defaults.cooldowns.afterRewardedAdSeconds),
      afterPurchaseDays: duration(timers.afterPurchaseDays, defaults.cooldowns.afterPurchaseDays, Number.MAX_SAFE_INTEGER / 86_400_000),
    },
    sessionGrace: {
      activeSeconds: duration(grace.activeSeconds, defaults.sessionGrace.activeSeconds),
      reapplyAfterBackgroundSeconds: duration(grace.reapplyAfterBackgroundSeconds, defaults.sessionGrace.reapplyAfterBackgroundSeconds),
    },
    showImmediatelyAfterPlayWithAds: flag(root.showImmediatelyAfterPlayWithAds, defaults.showImmediatelyAfterPlayWithAds),
  };
}
