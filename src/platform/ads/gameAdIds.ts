import android from '../../../config/android-ads.json';
import ios from '../../../config/ios-ads.json';

export interface PlatformAdIds {
  readonly admobAppId: string;
  readonly rewarded: string;
  readonly interstitial: string;
  readonly banner: string;
}

export const GAME_AD_IDS: {
  readonly applovinSdkKey: string;
  readonly android: PlatformAdIds;
  readonly ios: PlatformAdIds;
} = {
  applovinSdkKey: '',
  android,
  ios,
};
