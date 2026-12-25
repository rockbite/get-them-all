import { hasAdTicket, type RewardedAds } from '../app/RewardedAds';
import { ink } from './HudKit';

const video = {icon: 'boost-video', label: 'Watch ad', cost: 'Watch ad', tint: ink} as const;
const ticket = {icon: 'ad-ticket', label: 'Use ticket', cost: 'Use 1 ticket', tint: 0xffffff} as const;

/** The badge and the confirmation describe the same tender selected by RewardedAds.show. */
export const rewardAction = (ads?: RewardedAds) => hasAdTicket(ads) ? ticket : video;
