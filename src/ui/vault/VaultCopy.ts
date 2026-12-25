import { formatRings } from '../../game-data/formatAmount';
import { balance } from '../../game/UpgradeCatalog';
import { openingRings, rankEffect, vipRescueFraction, type VaultId } from '../../game/vault/VaultCatalog';
import { percent, t, type Message } from '../../localization';
import { campaignRewardedBoostSeconds } from '../../remote-config/rewardedBoostDuration';

export const vaultCopy = {
  vip: { name: 'VIP Pass', stat: 'VIP chance per batch', detail: 'Each batch can have one VIP. Rescue them to collect the batch bonus.' },
  remote: { name: 'Boost Remote', stat: 'Boosted fare', detail: 'Earn more rings while your income boost is active.' },
  pickaxe: { name: 'Gem Balloon', stat: 'Gem offer chance', detail: 'Scavenger balloons can offer six gems instead of rings.' },
  hourglass: { name: 'Overtime Clock', stat: 'Offline time limit', detail: 'Stations can earn rings for longer while you are away.' },
  tv: { name: 'Boost Timer', stat: 'Boost duration', detail: 'Each rewarded income boost lasts longer.' },
  piggy: { name: 'Rescue Bonus', stat: 'VIP rescue bonus', detail: 'Increase the rescue bonus on the whole batch.' },
  knife: { name: 'Night Shift', stat: 'Offline production rate', detail: 'Stations earn more rings while you are away.' },
  suitcase: { name: 'Balloon Cargo', stat: 'Balloon ring multiplier', detail: 'Scavenger balloons carry more rings.' },
  check: { name: 'Opening Fund', stat: 'Starting rings', detail: 'Start each new venue with extra rings.' },
} as const satisfies Record<VaultId, { name: Message; stat: Message; detail: Message }>;

export function vaultStat(id: VaultId, rank: number) {
  if (id === 'check') return formatRings(openingRings(rank));
  const effect = rankEffect(id, rank);
  switch (id) {
    case 'vip': case 'pickaxe': return percent(effect);
    case 'remote': return t('{multiplier}×', { multiplier: 2 * effect });
    case 'hourglass': return t('{hours}h', { hours: balance.offlineCapSeconds * effect / 3600 });
    case 'tv': {
      const total = campaignRewardedBoostSeconds(effect);
      const minutes = Math.floor(total / 60), seconds = total % 60;
      return seconds ? t('{minutes}m {seconds}s', { minutes, seconds }) : t('{minutes}m', { minutes });
    }
    case 'piggy': return '+' + percent(vipRescueFraction * effect);
    case 'knife': return percent(balance.offlineProductionFraction * effect);
    case 'suitcase': return t('{multiplier}×', { multiplier: effect });
  }
}
