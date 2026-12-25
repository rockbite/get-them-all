import { deliverEventAd, type RewardedAds } from '../../app/RewardedAds';
import { uniqueId } from '../../platform/UniqueId';

export async function watchPackageAction(
  ads: RewardedAds, occurrence: string, instance: number, reserve: (instance: number) => boolean, allowTicket = false, skinHash?: string,
) {
  if (!ads.isReady('event-package-action', !allowTicket) || !reserve(instance)) return 'unavailable';
  const target = skinHash ? {skinHash, instance} : instance;
  const outcome = allowTicket
    ? await ads.show('event-package-action', occurrence, target, 'allow-ticket')
    : await ads.show('event-package-action', occurrence, target);
  // Native ads journal and deliver the receipt themselves. Web providers delegate fulfillment.
  if (outcome !== 'rewarded') return outcome;
  return await deliverEventAd(occurrence, 'event-package-action', uniqueId(), target) ? 'granted' : 'unavailable';
}
