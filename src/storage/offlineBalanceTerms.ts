import { BigNumber } from '../game-data/BigNumber';
export interface OfflineBalanceTerms {
  rate: string;
  waitingRings: string;
  capSeconds: number;
  minimumSeconds: number;
  cashCapSeconds: number;
  cashPeriodSeconds: number;
  adMultiplier: number;
}
/** Optional only for saves from before mutations. Present malformed terms must not silently reprice earnings. */
export function readOfflineBalanceTerms(raw: unknown): OfflineBalanceTerms | undefined {
  if (raw === undefined) return;
  const value = raw as OfflineBalanceTerms;
  if (!value || typeof value !== 'object') throw Error('Invalid saved offline balance.');
  for (const text of [value.rate, value.waitingRings]) {
    if (typeof text !== 'string' || BigNumber.fromSaveString(text).compareTo(BigNumber.ZERO) < 0) throw Error('Invalid saved offline amount.');
  }
  for (const key of ['capSeconds', 'minimumSeconds', 'cashCapSeconds', 'cashPeriodSeconds', 'adMultiplier'] as const)
    if (!Number.isFinite(value[key]) || value[key] < 0) throw Error('Invalid saved offline term: ' + key);
  if (!value.cashPeriodSeconds || value.adMultiplier < 1) throw Error('Invalid saved offline payout rate.');
  return value;
}
