export const bannerAdsKey = 'banner_ads_enabled';

export function bannerEligible(enabled: boolean, exempt: boolean, firstPlay: number, now: number) {
  return enabled && !exempt && firstPlay > 0 && now - firstPlay >= 48 * 3_600_000;
}
