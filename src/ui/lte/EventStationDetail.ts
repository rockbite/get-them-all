import { BigNumber } from '../../game-data/BigNumber';
import { formatPrice, formatRings } from '../../game-data/formatAmount';
import { stationQuestIcon } from '../../game/stations/StationLayout';
import { t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import { eventVenueLevel } from '../../lte/content/eventVenue';
import type { EventContent } from '../../lte/content/types';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { EventStationView } from '../../lte/economy/EventReadModel';
import { toGame, type Exact } from '../../lte/economy/EventAmounts';
import { ink } from '../HudKit';
import { outingDuration } from '../StationUpgradeCard';
import { fitManagerCopy, managerDialogWidth, managerLevel, managerNext, managerPurchase, managerStat, managerWell } from '../managers/ManagerDialogArt';
import type { PlayArt } from './EventPlayArt';

// Figma's redesigned station card dialog (Renovation section, file Fm6gdzTyeQmDQ9BZUJzUQ4) shares the event Manager
// dialog's frame: its 330-unit panel, the stats well from 170 with one 48-unit stat row each, and its footer.
// The station art sits on a plain #e8ddd0 inset instead of a rarity card, beside its level.
const heroColor = 0xe8ddd0;
const lockedFooter = 44, bottomMargin = 18;

type StationCard = NonNullable<EventStationView['card']>;
interface StationStat { icon: string; label: string; current: string; next?: string }

/** The stat rows the station card dialog shows: Rings per outing, Outing duration and, when a card changes it, the station level price. */
export function stationCardStats(economy: EventEconomy, station: EventStationView, card: StationCard): StationStat[] {
  const runtime = economy.runtime;
  const now = runtime.getBusinessStats(station.id);
  const next = card.level < card.maxLevel ? runtime.getBusinessStats(station.id, card.level + 1) : now;
  const amount = BigNumber.pool();
  const rings = (value: Exact) => formatRings(toGame(value, amount));
  const stat = (icon: string, label: string, current: string, forecast: string): StationStat =>
    ({ icon, label, current, next: current === forecast ? undefined : forecast });
  const stats = [
    stat('upgrade-earnings', t('Rings per outing'), rings(now.payout), rings(next.payout)),
    stat('tag-time', t('Outing duration'), outingDuration(now.durationSeconds), outingDuration(next.durationSeconds)),
  ];
  if (now.nextLevelCost && next.nextLevelCost && !now.discountMultiplier.eq(next.discountMultiplier)) {
    stats.push(stat('upgrades', t('Station level price'), rings(now.nextLevelCost), rings(next.nextLevelCost)));
  }
  amount.free();
  return stats;
}

function stationFooter(statCount: number) {
  return 201 + statCount * 48;
}

/** The dialog's height before any stat copy wraps: a purchase footer, the locked note, or no footer at the maximum level. */
export function eventStationDetailHeight(economy: EventEconomy, station: EventStationView, card: StationCard) {
  const footer = stationFooter(stationCardStats(economy, station, card).length);
  if (card.blockedBy === 'max-level') return footer - 11 + bottomMargin;
  return footer + (card.blockedBy === 'locked' ? lockedFooter : 80) + bottomMargin;
}

/** Draws the station card dialog below its title and returns how much taller than their base rows the stats grew. */
export function drawEventStationDetail(art: PlayArt, economy: EventEconomy, content: EventContent, station: EventStationView,
  card: StationCard, upgrade: () => void) {
  const { kit, face } = art;
  const anchor = rightToLeft() ? 1 : 0;
  kit.panel(face, { radius: 10, color: heroColor }, inlineX(managerDialogWidth, 8, 94), 55, 94, 104);
  const { icon, tint } = stationQuestIcon(eventVenueLevel(content), station.slot);
  kit.icon(face, icon, inlineX(managerDialogWidth, 55), 107, 76, tint);
  const level = kit.label(face, t('Level {level} / {max}', { level: card.level, max: card.maxLevel }),
    inlineX(managerDialogWidth, 110), 107.5, 22, ink, 'black', anchor);
  level.scale.set(Math.min(1, 192 / Math.max(1, level.width)));

  const stats = stationCardStats(economy, station, card);
  const footer = stationFooter(stats.length);
  const max = card.blockedBy === 'max-level';
  const well = managerWell(kit, face, 170, footer - 181);
  managerLevel(kit, face, 179.5, t('Level {level}', { level: card.level }),
    max ? t('Max level') : t('Level {level}', { level: card.level + 1 }), max ? ink : managerNext);
  let grown = 0;
  for (const [index, stat] of stats.entries()) {
    grown += managerStat(kit, face, 210.5 + index * 48 + grown, stat.icon, stat.label, stat.current, stat.next, undefined, true);
  }
  well.resize(footer - 181 + grown);

  const top = footer + grown;
  if (card.blockedBy === 'locked') {
    managerWell(kit, face, top, lockedFooter, true);
    fitManagerCopy(kit.label(face, '', managerDialogWidth / 2, top + lockedFooter / 2, 14, ink, true, .5),
      t('Open this station to upgrade its card'), 280);
  } else if (!max) {
    const label = t('Upgrade to level {level}', { level: card.level + 1 });
    const blueCash = economy.model.wallets.blueCash;
    const costs = [];
    const spoken = [label];
    if (card.cardsRequired !== undefined) {
      costs.push({ icon: 'manager-cards', value: card.cards + ' / ' + card.cardsRequired, short: card.cards < card.cardsRequired });
      spoken.push(t('{cards} / {required} cards', { cards: card.cards, required: card.cardsRequired }));
    }
    if (card.blueCashRequired) {
      const owned = formatRings(blueCash), required = formatPrice(card.blueCashRequired);
      costs.push({ icon: 'cash-blue', value: owned + ' / ' + required, short: blueCash.compareTo(card.blueCashRequired) < 0 });
      spoken.push(t('{amount} / {required} blue cash', { amount: owned, required }));
    }
    const button = managerPurchase(kit, face, top, label, costs);
    art.input.set('upgrade', button.bounds, { label: spoken.join('. '), press: button.press, activate: upgrade });
  }
  return grown;
}
