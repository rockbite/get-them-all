import { t, plural, tContent } from '../../localization';
import { BigNumber } from '../../game-data/BigNumber';
import { balanceAmount } from '../../game-data/balance/amount';
import { formatRings } from '../../game-data/formatAmount';
import { boxCards, cappedCardCash, grantCards, managerCard, managerRoster, type ManagerAccount, type ManagerDef } from '../managers/ManagerEconomy';
import { boxRules, campaignBoxNames, type CampaignBox } from '../boxes/BoxOffers';

import type { AwardItem, ConsumableReward, TimedConsumableReward } from './RewardItem';
import { applyConsumable, consumables, type ConsumableAccount } from './Consumables';

export interface AwardAccount extends ManagerAccount, ConsumableAccount { gems: BigNumber }
export type AppliedItem =
  | ConsumableReward
  | { kind: 'gems' | 'cash'; amount: BigNumber }
  | { kind: 'manager-cards'; managerId: string; count: number; cashInstead?: BigNumber }
  | { kind: 'event-manager-level'; managerId: string; level: number }
  | { kind: 'box'; box: CampaignBox; cards: string[] };

type Grant = (account: AwardAccount, position: { city: number; clearedVenues: number }, random: () => number) => AppliedItem;

export interface RewardPayload {
  key: string;
  name: string;
  icon: string;
  quantity: BigNumber;
  label: string;
  description: string;
  manager?: ManagerDef;
  box?: CampaignBox;
  grant?: Grant;
  unavailable?: 'unknown-kind' | 'unknown-manager';
}

function unavailable(key: string, reason: RewardPayload['unavailable']): RewardPayload {
  return { key, get name() { return t('Unknown reward'); }, icon: 'lock', quantity: new BigNumber(), get label() { return t('Update the game to collect'); },
    get description() { return t('Update the game to inspect and collect this reward.'); }, unavailable: reason };
}

function grantEventLevel(account: AwardAccount, featured: ManagerDef): AppliedItem {
  let recipient = featured;
  const reward = managerCard(account, featured.id);
  if (reward.level === reward.maxLevel) {
    // Prefer the least developed owned exclusive. Roster order breaks ties consistently across clients.
    const alternate = managerRoster.filter(manager => manager.eventExclusive && account.managers[manager.id])
      .map(manager => ({ manager, card: managerCard(account, manager.id) }))
      .filter(({ card }) => card.level < card.maxLevel)
      .sort((a, b) => a.card.level - b.card.level)[0];
    if (!alternate) {
      const amount = cappedCardCash(featured.id, 1);
      account.cash.add(amount).round();
      return { kind: 'cash', amount };
    }
    recipient = alternate.manager;
  }
  const card = managerCard(account, recipient.id);
  const level = card.level + 1;
  account.managers[recipient.id] = { level, cards: level === card.maxLevel ? 0 : card.cards };
  if (level === card.maxLevel && card.cards) account.cash.add(cappedCardCash(recipient.id, card.cards)).round();
  return { kind: 'event-manager-level', managerId: recipient.id, level };
}

/** Resolves an authored gift. Only the inventory transaction calls its grant function. */
export function rewardPayload(item: AwardItem | TimedConsumableReward): RewardPayload {
  switch (item.kind) {
    case 'consumable': {
      const { id } = item, quantity = new BigNumber().set(item.count);
      return { key: 'consumable:' + id + ':' + item.delivery, icon: consumables[id].icon, quantity,
        get name() { return id === 'superDoor' ? t('Super Door') : t('×{multiplier} ring income', { multiplier: consumables[id].multiplier }); },
        get label() { return t('{name} ×{amount}', { name: this.name, amount: formatRings(quantity) }); },
        get description() {
          const minutes = ('secondsPerUse' in item ? item.secondsPerUse : consumables[id].seconds) / 60;
          const effect = id === 'superDoor' ? t('Spin faster and vacuum the crowd into your door for {minutes} min.', { minutes })
            : t('×{multiplier} ring income for {minutes} min', { multiplier: consumables[id].multiplier, minutes });
          return effect + '\n' + t(item.delivery === 'activate' ? 'Starts when collected.' : 'Open Boosts to use it.');
        },
        grant(account) {
          applyConsumable(account, item, Date.now());
          return { ...item };
        } };
    }
    case 'cash':
    case 'gems': {
      const cash = item.kind === 'cash';
      const quantity = balanceAmount(item.amount);
      return { key: item.kind, get name() { return cash ? t('Cash') : t('Gems'); }, icon: cash ? 'cash' : 'gem', quantity,
        get label() { return t(cash ? '{amount} cash' : '{amount} gems', { amount: formatRings(quantity) }); },
        get description() { return cash ? t('Spend cash to level up your campaign managers.') : t('Spend gems in the campaign shop on boxes and cash.'); },
        grant(account) {
          account[item.kind].add(quantity).round();
          return { kind: item.kind, amount: quantity };
        } };
    }
    case 'manager-cards': {
      const key = 'manager:' + item.managerId;
      const manager = managerRoster.find(m => m.id === item.managerId);
      if (!manager || manager.eventExclusive || manager.premiumExclusive) return unavailable(key, 'unknown-manager');
      return { key, manager, get name() { return tContent(manager.name); }, icon: 'manager-cards', quantity: new BigNumber().set(item.count),
        get label() { return plural('{count} {name} card', '{count} {name} cards', item.count, { name: tContent(manager.name) }); },
        get description() { return t('Collect cards to unlock and upgrade {name}.', { name: tContent(manager.name) }); },
        grant(account) {
          const before = new BigNumber().set(account.cash);
          grantCards(account, manager.id, item.count);
          return account.cash.compareTo(before) === 0 ? { ...item } :
            { ...item, cashInstead: new BigNumber().set(account.cash).sub(before).round() };
        } };
    }
    case 'event-manager-level': {
      const key = 'event-level:' + item.managerId;
      const manager = managerRoster.find(m => m.id === item.managerId && m.eventExclusive);
      if (!manager) return unavailable(key, 'unknown-manager');
      return { key, manager, icon: 'manager-cards', quantity: new BigNumber('1'),
        get name() { return tContent(manager.name); },
        get label() { return t('Unlock or upgrade {name} by one level.', { name: tContent(manager.name) }); },
        get description() { return this.label; },
        grant(account) { return grantEventLevel(account, manager); } };
    }
    case 'box': {
      const box = item.box;
      return { key: 'box:' + box, box, get name() { return campaignBoxNames[box]; }, icon: 'box-' + box + '-mini',
        quantity: new BigNumber().set(item.count), get label() {
          return box === 'big' ? plural('{count} big box', '{count} big boxes', item.count)
            : plural('{count} small box', '{count} small boxes', item.count);
        },
        get description() { return t(box === 'big' ? 'Each big box contains {count} campaign manager cards.'
          : 'Each small box contains {count} campaign manager cards.', { count: boxRules[box].draws }); },
        grant(account, position, random) {
          const cards = boxCards(box, item.count, position.city, position.clearedVenues, undefined, [], random);
          for (const id of cards) grantCards(account, id, 1);
          return { kind: 'box', box, cards };
        } };
    }
    default: return unavailable('unsupported:' + item.originalKind, 'unknown-kind');
  }
}
