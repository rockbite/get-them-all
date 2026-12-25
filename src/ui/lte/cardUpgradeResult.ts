import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { stationName } from '../../game/stations/StationLayout';
import { t } from '../../localization';
import { eventVenueLevel } from '../../lte/content/eventVenue';
import { castName } from '../../lte/content/skinText';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import { Decimal, toGame } from '../../lte/economy/EventAmounts';
import { outingDuration } from '../StationUpgradeCard';
import type { CardBonusLine } from './cardBonusLine';
import { cardEffects, cardMultiplierPreview } from './cardMultiplierPreview';

export interface UpgradeShot {
  slot?: number;
  title: string;
  caption: string;
  stats: CardBonusLine[];
}

export function cardUpgradeShots(economy: EventEconomy, kind: 'manager' | 'station-card', id: string, before: number): UpgradeShot[] {
  const { runtime, content, model } = economy;
  const manager = kind === 'manager' ? runtime.characterById.get(id)! : undefined;
  const station = kind === 'station-card' ? model.stations.find(s => s.id === id) : undefined;
  const after = manager ? runtime.getManagerUpgradeStatus(id).currentLevel : runtime.getBusinessUpgradeStatus(id).currentLevel;
  const rows = manager?.cardBonuses ?? runtime.businessById.get(id)!.cardBonuses;
  const stats: CardBonusLine[] = [];
  for (const [key, label, icon] of cardEffects) {
    const current = cardMultiplierPreview(rows, before, key).current;
    const next = cardMultiplierPreview(rows, after, key).current;
    if (current !== next) stats.push({ label: t(label), icon, current, next });
  }
  if (manager?.currencyCollector) {
    const levels = manager.currencyCollector.levels;
    const reward = (rank: typeof levels[number]) =>
      formatRings(toGame(new Decimal(rank.amount), new BigNumber())) + ' / ' + outingDuration(rank.intervalSeconds);
    const old = levels.find(r => r.level === before), earned = levels.find(r => r.level === after)!;
    stats.push({ label: t('Blue cash'), icon: 'cash-blue', current: old ? reward(old) : reward(earned), next: old ? reward(earned) : undefined });
  }
  if (!stats.length) {
    stats.push({ label: '', icon: 'manager-cards', current: t('Level {level}', { level: before }), next: t('Level {level}', { level: after }) });
  }
  const level = t('Level {level} → {next}', { level: before, next: after });
  const name = manager && castName(content.skin, content.managers.get(id)!);
  const venue = eventVenueLevel(content);
  const targets = station ? [station] : model.stations.filter(s => manager?.kind === 'character' &&
    (manager.businessInfluence === 2 ? s.state !== 'locked' : s.id === manager.upgradeBusinessId));
  if (!targets.length) return [{
    title: name!, caption: manager?.businessInfluence === 2 ? t('All stations') + ' · ' + level : level,
    stats,
  }];
  return targets.map(target => ({
    slot: target.state === 'locked' ? undefined : target.slot,
    title: stationName(venue, target.slot), caption: name ? name + ' · ' + level : level,
    stats,
  }));
}
