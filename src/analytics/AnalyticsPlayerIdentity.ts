import type { AnalyticsParams } from './RockbiteAnalytics';
import { analyticsGlobals } from './AnalyticsGlobals';

/** Older frozen records carry the player UUID as player_id. Preserve that owner, never the recovering player. */
export function playerAnalyticsParams(params: AnalyticsParams, legacyInstallationId?: string): AnalyticsParams {
  const { player_id: legacyPlayer, user_id: previous, ...rest } = params;
  const user = typeof legacyPlayer === 'string' && legacyPlayer.trim() ? legacyPlayer : previous;
  return analyticsGlobals({ ...rest, ...(typeof user === 'string' && user.trim() && user !== legacyInstallationId ? { user_id: user } : {}) });
}
