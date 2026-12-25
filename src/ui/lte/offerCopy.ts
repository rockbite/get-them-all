import { inlineNoun } from '../../localization/inlineNoun';
import { t } from '../../localization';
import { castName } from '../../lte/content/skinText';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { OfferSummary } from '../../lte/economy/EventOffers';
import type { EventReward } from '../../lte/economy/EventReadModel';
import { eventVenueLevel, eventStationIcon } from '../../lte/content/eventVenue';
import { stationName } from '../../game/stations/StationLayout';
import { formatPrice } from '../../game-data/formatAmount';
import { BigNumber } from '../../game-data/BigNumber';
import { rewardIcon } from './EventStarFlights';

export type OfferDetail = NonNullable<ReturnType<EventEconomy['offerDetail']>>;
export function offerStation(economy: EventEconomy, offer: OfferSummary) {
  const content = economy.content;
  const goal = content.balance.goals.find(goal => goal.id === offer.goalId);
  const r = goal?.requirements;
  const id = offer.businessId ?? r?.businessToAutomateId ?? r?.businessForLevelGoalId ?? r?.businessToOwnId ??
    r?.businessToUpgradeId ?? r?.businessToCollectId ?? content.balance.characters.find(c => c.id === r?.characterToUpgradeId)?.upgradeBusinessId;
  const station = content.venue.stations.find(s => s.businessId === id);
  if (!station) return;
  const name = stationName(eventVenueLevel(content), station.slot);
  const lead = [...content.managers.values()].find(m => m.stationSlot === station.slot && m.role === 'lead');
  return { name, lead, type: station.type, emblem: eventStationIcon(content, station.type),
    busCrew: station.type === 'bus' && name === t('Bus Stop') };
}
export function offerTitle(economy: EventEconomy, offer: OfferSummary) {
  const station = offerStation(economy, offer);
  if (station?.busCrew) return t('Bus crew pack');
  if (station) return t('{station} pack', { station: station.name });
  return offer.milestoneIndex >= 0 ? t('Stage {stage} pack', { stage: offer.milestoneIndex + 1 }) : t('Event supply pack');
}
export function rewardAppearance(economy: EventEconomy, reward: Pick<EventReward, 'kind' | 'id'>) {
  const manager = economy.content.managers.get(reward.id ?? '');
  if (manager) return { name: castName(economy.content.skin, manager), portrait: manager.art, icon: 'manager-cards' };
  if (reward.kind === 'station-card') {
    const s = economy.content.venue.stations.find(s => s.businessId === reward.id);
    if (s) return { name: stationName(eventVenueLevel(economy.content), s.slot), icon: eventStationIcon(economy.content, s.type) ?? 'evac-' + s.type };
  }
  const names: Partial<Record<EventReward['kind'], string>> = { 'blue-cash': t('Blue cash'), gems: t('Gems'), 'event-rings': t('Rings') };
  const name = names[reward.kind];
  return { name: name ?? t('Cards'), icon: rewardIcon(reward.kind) };
}
export function offerBenefit(economy: EventEconomy, detail: OfferDetail, reward: EventReward, possible: boolean) {
  const title = rewardAppearance(economy, reward).name;
  const qty = formatPrice(reward.amount);
  const c = possible
    ? detail.conditionalCardEffects.find(c => c.rewardIndex === detail.possibleRewards.indexOf(reward))
    : detail.cardEffects.find(c => c.id === reward.id);
  if (possible && !c) return { title, level: t('Possible reward'), headline: '×' + qty,
    reason: t('This item can drop when the pack opens.'), cost: '' };
  if (!c) {
    const wallet = reward.kind === 'blue-cash' ? economy.model.wallets.blueCash
      : reward.kind === 'event-rings' ? economy.model.wallets.eventRings : reward.kind === 'gems' ? economy.model.wallets.gems : undefined;
    const balance = wallet && formatPrice(new BigNumber().set(wallet).add(reward.amount));
    const reason = reward.kind === 'blue-cash' ? t('Pay for manager and station card upgrades.') :
      reward.kind === 'event-rings' ? t('Build and upgrade event stations.') :
      reward.kind === 'gems' ? t('Added to your gem balance.') : reward.kind === 'manager' ? t('Adds this manager to your event crew.') : t('Added to your event card inventory.');
    return { title, level: wallet ? t('Included currency') : t('Event manager'), headline: t('+{amount} {item}', { amount: qty, item: wallet ? inlineNoun(title) : title }), reason,
      cost: balance ? t('After purchase: {amount}', { amount: balance }) : '' };
  }
  const next = c.upgrades[0], station = economy.model.stations.find(s => s.id === reward.id || s.automation.managerId === reward.id);
  const cost = c.cardsRequired && c.blueCashRequired ?
    t('Upgrade cost: {cards} cards + {cash} blue cash', { cards: formatPrice(c.cardsRequired), cash: formatPrice(c.blueCashRequired) }) : '';
  // Figma's "Upgrade cost" row shows the two amounts on their own chips.
  const price = c.cardsRequired && c.blueCashRequired ? { cards: c.cardsRequired, cash: c.blueCashRequired } : undefined;
  const bonus = c.nextBonus;
  const bus = station && economy.content.venue.stations[station.slot]?.type === 'bus' ||
    reward.id && economy.content.venue.stations[economy.content.managers.get(reward.id)?.stationSlot ?? -1]?.type === 'bus';
  const gains = [
    [bonus?.payoutMultiplier, bus ? '{multiplier}× rings per bus trip' : '{multiplier}× rings per trip'],
    [bonus?.speedMultiplier, '{multiplier}× production speed'],
    [bonus?.discountMultiplier, '{multiplier}× upgrade discount multiplier'],
  ] as const;
  const benefits = gains.flatMap(([value, message]) =>
    value == null || Number(value) === 1 ? [] : [t(message, { multiplier: Number(value) })]);
  const level = next
    ? t('Level {level} → {next}', { level: c.level, next: next.level })
    : t('Level {level}', { level: c.level });
  const levelLabel = possible ? t('If drawn · {level}', { level }) : level;
  if (!next) {
    const short = c.cardsRequired && c.cardsAfter.compareTo(c.cardsRequired) < 0;
    const need = short ? t('{amount} more cards needed.', { amount: formatPrice(new BigNumber().set(c.cardsRequired!).sub(c.cardsAfter)) }) :
      c.blockedBy === 'soft-currency' ? t('More blue cash needed.') : '';
    const benefit = c.nextLevel && benefits.length ? t('Level {level}: {benefits}.', { level: c.nextLevel, benefits: benefits.join(' · ') }) : '';
    return { title, level: levelLabel, price,
      headline: c.cardsRequired ? t('{owned} / {required} cards', { owned: formatPrice(c.cardsAfter), required: formatPrice(c.cardsRequired) }) : t('+{amount} cards', { amount: qty }),
      reason: [need, benefit].filter(Boolean).join(' ') || (c.blockedBy === 'max-level' ? t('Already at maximum level.') : t('Added to your event inventory.')), cost };
  }
  const automation = station?.automation;
  const qualifies = automation && automation.managerId === reward.id && c.level < automation.managerLevelRequired && next.level >= automation.managerLevelRequired;
  return { title, level: levelLabel, price,
    headline: benefits[0] ?? t('Next upgrade ready'),
    reason: [benefits.slice(1).join(' · '), qualifies ? t('Meets the manager requirement for automation.') :
      c.kind === 'station-card' ? t('Available after upgrading this station card.') : t('Available after upgrading this manager.')].filter(Boolean).join(' '), cost };
}
