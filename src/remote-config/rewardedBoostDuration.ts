import { progression as balance, activeBalanceArtifact } from '../game-data/balance/runtime';
import { remoteConfig } from './RemoteConfig';

function boostSeconds(key: string, defaultSeconds: number) {
  const minutes = remoteConfig.number(key, defaultSeconds / 60);
  return minutes > 0 && Number.isSafeInteger(minutes) && Number.isSafeInteger(minutes * 60_000)
    ? minutes * 60 : defaultSeconds;
}

export function campaignRewardedBoostSeconds(timerMultiplier: number) {
  const base = activeBalanceArtifact() ? balance.incomeBoostSeconds : boostSeconds('campaign_x2_boost_rewarded_ad_duration', balance.incomeBoostSeconds);
  return Math.round(base * timerMultiplier);
}

export function lteRewardedBoostSeconds() {
  return boostSeconds('lte_x2_boost_rewarded_ad_duration', 30 * 60);
}
