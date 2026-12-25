import { drawManagerInfo, drawEventReceiptInfo } from '../managers/ManagerRarity';
import type { LteCharacter } from '../../../vendor/lte-runner/src/runtime/types';
import type { CurrencyCollectorState } from '../../../vendor/lte-runner/src/runtime/CurrencyCollectorRuntime';
import type { Sprite } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { stationName, stationQuestIcon } from '../../game/stations/StationLayout';
import { t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import { eventVenueLevel } from '../../lte/content/eventVenue';
import { formatEventTime } from '../../lte/formatEventTime';
import type { EventContent, EventManagerBinding } from '../../lte/content/types';
import type { EventManagerView } from '../../lte/economy/EventReadModel';
import { ink, muted, placeInline } from '../HudKit';
import { outingDuration } from '../StationUpgradeCard';
import { fitManagerCopy, managerDialogWidth, managerLevel, managerPortraitPlate, managerStat, managerWell } from '../managers/ManagerDialogArt';
import { placeDialogPortrait } from '../managers/ManagerDialogPortrait';
import type { PlayArt } from './EventPlayArt';
import { Decimal, toGame } from '../../lte/economy/EventAmounts';
import { drawCardBonusLine, type CardBonusLine } from './cardBonusLine';
import { eventManagerSpecialties } from './eventManagerBadge';
import { cardEffects, cardMultiplierPreview } from './cardMultiplierPreview';

function detailEffects(character: LteCharacter, manager: EventManagerView) {
  return manager.role === 'global' ? cardEffects : eventManagerSpecialties(character);
}

export function eventManagerFooter(character: LteCharacter, manager: EventManagerView) {
  return 201 + Math.max(1, detailEffects(character, manager).length) * 48;
}

export function eventManagerDetailHeight(character: LteCharacter, manager: EventManagerView) {
  return eventManagerFooter(character, manager) + (manager.blockedBy === 'max-level' ? 60 : 98);
}

/** Returns how much taller than their base rows the stats grew, which pushes the footer down by as much. */
export function drawEventManagerDetail(art: PlayArt, content: EventContent, binding: EventManagerBinding,
  character: LteCharacter, manager: EventManagerView, portrait: Sprite, live: boolean) {
  const { kit, face } = art;
  const venue = eventVenueLevel(content);
  const locked = !manager.owned;
  const anchor = rightToLeft() ? 1 : 0;
  const x = inlineX(managerDialogWidth, 110);
  const assignment = binding.stationSlot !== undefined ? stationName(venue, binding.stationSlot)
    : binding.role === 'collector' ? t('Collector') : t('All stations');

  const center = managerPortraitPlate(face, manager.rarity);
  face.addChild(portrait);
  placeDialogPortrait(portrait, center, live);
  const scope = kit.label(face, '', x, 67.5, 15, ink, true, anchor);
  fitManagerCopy(scope, assignment, 165);
  if (binding.stationSlot !== undefined) {
    const icon = stationQuestIcon(venue, binding.stationSlot);
    kit.icon(face, icon.icon, inlineX(managerDialogWidth, 110 + scope.width + 13), 67.5, 22, icon.tint);
  }
  drawManagerInfo(kit, face, manager.rarity, {
    locked, eventOnly: true, description: binding.role === 'collector' ? t('Collects blue cash for you over time.')
      : binding.role === 'global' ? t('Boosts payout at all stations') : '',
  });

  const currentLevel = Math.max(1, manager.level);
  const nextLevel = currentLevel < manager.maxLevel ? currentLevel + 1 : undefined;
  const effects = detailEffects(character, manager);
  const statsWell = managerWell(kit, face, 170, eventManagerFooter(character, manager) - 181);
  managerLevel(kit, face, 179.5, t('Level {level}', { level: currentLevel }),
    nextLevel === undefined ? undefined : t('Level {level}', { level: nextLevel }));
  if (nextLevel !== undefined) {
    const cap = kit.label(face, t('Max level {level}', { level: manager.maxLevel }), inlineX(managerDialogWidth, 16), 179.5, 12, ink, true, anchor);
    cap.scale.set(Math.min(1, 146 / Math.max(1, cap.width)));
  }
  const collector = character.currencyCollector?.levels[currentLevel - 1];
  let grown = 0;
  if (collector) {
    const next = nextLevel === undefined ? undefined : character.currencyCollector?.levels[nextLevel - 1];
    const rate = (row: typeof collector) => formatRings(new BigNumber(row.amount)) + ' / ' + outingDuration(row.intervalSeconds);
    grown = managerStat(kit, face, 210.5, 'cash-blue', t('Blue cash'), rate(collector), next && rate(next));
  } else {
    for (const [index, [key, label, icon]] of effects.entries()) {
      const { current, next } = cardMultiplierPreview(character.cardBonuses, currentLevel, key);
      grown += managerStat(kit, face, 210.5 + index * 48 + grown, icon === 'upgrade-earnings' ? 'tag-earnings' : icon, t(label), next && current === '×1' ? '' : current, next);
    }
  }
  statsWell.resize(eventManagerFooter(character, manager) - 181 + grown);
  return grown;
}

export function drawManagerCollection(art: PlayArt, state: CurrencyCollectorState, y: number, claim: () => void) {
  const amount = formatRings(new BigNumber(state.amount));
  if (state.claimable) {
    const label = t('Collect {amount} blue cash', { amount });
    const button = art.kit.finishButton(art.face, label, 18, y, 294, 42, 17, 0, 'green');
    art.input.set('collect-manager-cash', { x: 18, y, width: 294, height: 42 }, { label, press: button.press, activate: claim });
    return;
  }
  art.kit.panel(art.face, 'quiet', 18, y, 294, 42);
  art.text(t('{amount} blue cash', { amount }), 165, y + 11, 15, 280);
  const timer = art.text('', 165, y + 30, 13, 280, muted);
  let lastSecond = -1;
  return (remainingSeconds: number) => {
    const seconds = Math.ceil(remainingSeconds);
    if (seconds === lastSecond) return;
    lastSecond = seconds;
    timer.text = t('{time} left', { time: formatEventTime(seconds) });
    timer.scale.set(Math.min(1, 280 / Math.max(1, timer.getLocalBounds().width)));
  };
}

export function drawEventManagerInspection(art: PlayArt, content: EventContent, binding: EventManagerBinding,
  character: LteCharacter, manager: EventManagerView, portrait: Sprite) {
  const { kit, face } = art;
  const venue = eventVenueLevel(content);
  const assignment = binding.stationSlot !== undefined ? stationName(venue, binding.stationSlot)
    : binding.role === 'collector' ? t('Collector') : t('All stations');
  const scopeIcon = binding.stationSlot === undefined
    ? { icon: binding.role === 'collector' ? 'clock' : 'people', tint: ink }
    : stationQuestIcon(venue, binding.stationSlot);

  const center = 170;
  drawEventReceiptInfo(kit, face, manager.rarity, center, 57);
  const frameY = 73, frameHeight = 101;
  const frameWidth = portrait.width + 8;
  kit.panel(face, 'quiet', center - frameWidth / 2, frameY, frameWidth, frameHeight).tint = 0xede1d3;
  face.addChild(portrait);
  portrait.position.set(center, frameY + frameHeight / 2);

  const stationIcon = kit.icon(face, scopeIcon.icon, 0, 0, 20, scopeIcon.tint);
  const station = kit.label(face, assignment, 0, 0, 17, ink, true);
  const level = kit.label(face, t('Level {level}', { level: manager.level }),
    0, 0, 13, muted);
  level.scale.set(Math.min(1, 110 / Math.max(1, level.width)));
  const divider = kit.rule(face, 0, 0, 1, 13, 0xd4c2b1);
  const gap = 6;
  const titles = [stationIcon, station, divider, level];
  if (manager.level < manager.maxLevel) {
    const cap = kit.label(face, t('Max level {level}', { level: manager.maxLevel }), 0, 0, 13, muted);
    cap.scale.set(Math.min(1, 96 / Math.max(1, cap.width)));
    titles.push(kit.rule(face, 0, 0, 1, 13, 0xd4c2b1), cap);
  }
  const stationRoom = 292 - titles.reduce((sum, item) => sum + (item === station ? 0 : item.width), gap * (titles.length - 1));
  station.scale.set(Math.min(1, stationRoom / Math.max(1, station.width)));
  placeInline(titles, center, 188, gap, .5);

  const rank = manager.nextBonus ? manager.level + 1 : Math.max(1, manager.level);
  const currentLevel = manager.owned ? manager.level : 0;
  const stats: CardBonusLine[] = [];
  const collector = character.currencyCollector?.levels.find(b => b.level === rank);
  if (collector) {
    const amount = formatRings(toGame(new Decimal(collector.amount), new BigNumber()));
    stats.push({ icon: 'cash-blue', label: t('Blue cash'), current: amount + ' / ' + outingDuration(collector.intervalSeconds) });
  } else {
    for (const [key, name, icon] of eventManagerSpecialties(character)) {
      stats.push({ label: t(name), icon, ...cardMultiplierPreview(character.cardBonuses, currentLevel, key) });
    }
  }
  if (!stats.length) return;
  const headingText = collector && manager.nextBonus ? t('Next rank bonus') :
    stats.some(stat => stat.next) ? t('Level {level} → {next}', { level: currentLevel, next: currentLevel + 1 }) :
    t('Level {level}', { level: rank });
  const heading = kit.label(face, headingText, center, 211, 13, muted, true, .5);
  heading.scale.set(Math.min(1, 288 / Math.max(1, heading.width)));
  const top = 221, height = 39;
  const band = kit.panel(face, 'quiet', 18, top, 304, height);
  band.alpha = .28;
  const rowHeight = height / stats.length;
  stats.forEach((stat, i) => {
    drawCardBonusLine(kit, face, stat, center, top + rowHeight * (i + .5), 280, Math.min(22, rowHeight - 5));
  });
}
