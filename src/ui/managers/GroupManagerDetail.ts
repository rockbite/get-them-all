import type { Container } from 'pixi.js';
import { percent, t, tContent } from '../../localization';
import { nextGroupChance, type ManagerDef, type managerCard } from '../../game/managers/ManagerEconomy';
import type { HudKit } from '../HudKit';
import { managerStat } from './ManagerDialogArt';

/** Returns how much taller than their base rows the two stats grew. */
export function drawGroupManager(kit: HudKit, art: Container, manager: ManagerDef, card: ReturnType<typeof managerCard>) {
  const current = card.level ? card.circleBonus : card.nextCircleBonus;
  const next = card.level && current !== card.nextCircleBonus ? '+' + percent(card.nextCircleBonus) : undefined;
  const grown = managerStat(kit, art, 210.5, 'tag-earnings', t('Rings per walker'), '+' + percent(current), next, undefined, !!card.level && card.level < card.maxLevel);
  const milestone = nextGroupChance(card.level);
  const chance = percent(card.level ? card.abilityValue : card.nextAbilityValue);
  return grown + managerStat(kit, art, 258.5 + grown, 'evac-' + manager.transports[0], t('{route} trips finish instantly', { route: tContent(manager.assignment) }), chance, undefined,
    milestone ? t('Chance rises to {chance} at level {level}.', { chance: percent(milestone.chance), level: milestone.level }) : undefined);
}
