import type { LteCharacter } from '../../../vendor/lte-runner/src/runtime/types';
import { stationName, stationQuestIcon } from '../../game/stations/StationLayout';
import { t } from '../../localization';
import { ink } from '../HudKit';
import type { EventManagerBinding } from '../../lte/content/types';
import type { ManagerBadge } from '../managers/ManagerBadge';

import { cardEffects } from './cardMultiplierPreview';

// Rank one can be neutral. Keep the specialty visible for locked and starting cards.
export function eventManagerSpecialties(character: LteCharacter) {
  return cardEffects.filter(([key]) => character.cardBonuses.some(row => Number(row[key] ?? 1) !== 1));
}

/** The icon an event Manager's dialog shows beside its assignment. */
export function eventManagerScopeIcon(venue: Parameters<typeof stationQuestIcon>[0], binding: EventManagerBinding) {
  return binding.stationSlot === undefined
    ? { icon: binding.role === 'collector' ? 'clock' : 'people', tint: ink }
    : stationQuestIcon(venue, binding.stationSlot);
}

export function eventManagerBadge(venue: Parameters<typeof stationName>[0], binding: EventManagerBinding, character: LteCharacter): ManagerBadge {
  if (binding.role === 'collector') return { title: t('Collector') };

  const effects = eventManagerSpecialties(character).map(([, label]) => t(label));
  const title = binding.stationSlot === undefined ? t('All stations') : stationName(venue, binding.stationSlot);
  return { title, effects };
}
