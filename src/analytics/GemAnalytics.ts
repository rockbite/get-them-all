import type { BigNumber } from '../game-data/BigNumber';
import type { AnalyticsEvents } from './AnalyticsEvents';
import { analyticsAmount } from './AnalyticsAmount';
import { withOriginMode } from './GameModeContext';
import type { AnalyticsParams } from './RockbiteAnalytics';

export interface GemMovement {
  trans_type: 'source' | 'sink';
  origin_type: 'shop' | 'reward' | 'upgrade' | 'iap' | 'gameplay' | 'skip_ad' | 'rv';
  origin: string;
  amount: BigNumber;
}

/** Repopulation sends numeric gem counts. Keep large amounts lossless at the wire boundary. */
export function gemValue(amount: BigNumber) {
  return amount.compareToNumber(Number.MAX_SAFE_INTEGER) <= 0 ? analyticsAmount(amount) : amount.toSaveString();
}

/** A grant may finish on another map. Only carry the original map, never its old balance. */
export function captureGemMovement(events: AnalyticsEvents, { amount, ...fields }: GemMovement,
  context?: AnalyticsParams, wallet?: BigNumber) {
  if (amount.compareToNumber(0) <= 0) return;
  const event = events.capture('gems', { ...fields, transaction_count: 1, value: gemValue(amount) });
  const params = context ? withOriginMode(event.params, context) : event.params;
  // The common wallet omits empty currencies. A last-gem spend must show its zero balance.
  const balance = typeof params.balance === 'string' ? JSON.parse(params.balance) : {};
  balance.gems = wallet ? String(gemValue(wallet)) : balance.gems ?? '0';
  return { ...event, params: { game_context: 'main', ...params, balance: JSON.stringify(balance) } };
}
