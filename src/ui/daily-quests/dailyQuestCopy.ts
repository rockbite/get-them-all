import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { dailyTemplate, type DailyQuest, type DailyReward } from '../../game/daily-quests/DailyQuestData';
import { t, plural, tContent } from '../../localization';
import { managerDef } from '../../game/managers/ManagerEconomy';

export function dailyQuestTitle(quest: DailyQuest) {
  const family = dailyTemplate(quest.id).family;
  if (family === 'rings') return t('Earn {amount} rings', { amount: formatRings(quest.target) });
  // Non-ring objectives have fixed, small counts; only presentation needs native plural selection.
  const count = Number(quest.target.toIntegerString());
  switch (family) {
    case 'levels': return plural('Complete {count} level', 'Complete {count} levels', count);
    case 'ads': return plural('Watch {count} ad', 'Watch {count} ads', count);
    case 'boxes': return plural('Open {count} box', 'Open {count} boxes', count);
    case 'station': return plural('Buy {count} station level', 'Buy {count} station levels', count);
    case 'venue': return plural('Buy {count} venue upgrade', 'Buy {count} venue upgrades', count);
    case 'gate': return plural('Upgrade the gate {count} time', 'Upgrade the gate {count} times', count);
    case 'manager': return plural('Upgrade {count} manager', 'Upgrade {count} managers', count);
  }
}
export const dailyQuestIcon = (quest: DailyQuest) => ({ levels: 'quest-finish', rings: 'ring', ads: 'boost-video',
  boxes: 'box-small-mini', station: 'quest-level', venue: 'upgrades', gate: 'gear', manager: 'people' })[dailyTemplate(quest.id).family];
export const dailyRewardIcon = (reward: DailyReward) => ({ manager_cash: 'cash', gems: 'gem', double_income: 'shop-doubleIncome',
  fivefold_income: 'shop-fivefoldIncome', super_door: 'boost-super-door', manager_card: 'manager-cards' })[reward.kind];
/** The count on a reward tile: "×3" for amounts, the duration for timed boosts. */
export const dailyRewardBadge = (reward: DailyReward) =>
  reward.kind.endsWith('_income') || reward.kind === 'super_door' ? dailyRewardAmount(reward) : '×' + formatRings(reward.amount);
export function dailyRewardAmount(reward: DailyReward) {
  if (reward.kind.endsWith('_income') || reward.kind === 'super_door')
    return t('{minutes} min', { minutes: new BigNumber().set(reward.amount).div(new BigNumber('60')).toIntegerString() });
  return formatRings(reward.amount);
}
export function dailyRewardName(reward: DailyReward) {
  switch (reward.kind) {
    case 'manager_cash': return t('{amount} cash', { amount: formatRings(reward.amount) });
    case 'gems': return t('{amount} gems', { amount: formatRings(reward.amount) });
    case 'manager_card': return plural('{count} {name} card', '{count} {name} cards', 1, { name: tContent(managerDef(reward.managerId!).name) });
    case 'super_door': return t('Super Door · {time}', { time: dailyRewardAmount(reward) });
    default: return t('×{multiplier} ring income for {minutes} min', { multiplier: reward.kind === 'double_income' ? 2 : 5,
      minutes: new BigNumber().set(reward.amount).div(new BigNumber('60')).toIntegerString() });
  }
}
