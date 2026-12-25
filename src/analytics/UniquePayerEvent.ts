import type { AnalyticsParams } from './RockbiteAnalytics';
import { analyticsGlobals } from './AnalyticsGlobals';

export type UniquePayerValues = Record<string, string | number | boolean>;

// Ark's external context. Internal wallet, payer flags and environment never leave through this event.
const SHARED_FIELDS = ['app_id', 'platform', 'user_id', 'session_id', 'session_number', 'time', 'local_time',
  'first_open', 'client_version', 'install_client_version', 'gameplay_time', 'locale', 'geo', 'device_model',
  'os_version', 'build_id', 'appsflyer_id'] as const;

/** Also reads legacy protected first-payment proofs, which have a SKU but no captured shared fields. */
export function uniquePayerValues(sku: string, context: AnalyticsParams = {}, skuGroup?: string): UniquePayerValues {
  const source = analyticsGlobals(context);
  const values: UniquePayerValues = { sku, sku_group: skuGroup ?? sku };
  for (const key of SHARED_FIELDS) {
    const value = key === 'app_id' ? source.app_id ?? source.app_package : source[key];
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) values[key] = value;
  }
  if (typeof source.level === 'number' && Number.isSafeInteger(source.level) && source.level >= 1) {
    values.level_number = source.level;
    values.level_name = `branch_${source.level}`;
  }
  return values;
}
