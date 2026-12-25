import type { Mode } from '../lte/ModeController';
import type { AnalyticsParams } from './RockbiteAnalytics';

/** The mounted map owns monetization. A scheduled event or an open briefing does not. */
export function gameModeContext(mode?: Mode): AnalyticsParams {
  if (mode?.kind !== 'event') return { game_context: 'main' };
  return { game_context: 'lte', lte_id: mode.occurrenceId, lte_name: mode.visit.persistence.record.content.skin.id };
}

/** Keep the callback's own time and wallet, but only the original request can identify its map. */
export function withOriginMode(current: AnalyticsParams, origin: AnalyticsParams): AnalyticsParams {
  const result = { ...current };
  for (const key of ['game_context', 'lte_id', 'lte_name']) {
    if (origin[key] === undefined) delete result[key];
    else result[key] = origin[key];
  }
  return result;
}
