import { ACCOUNT_PREFIX, PACKAGE_ID } from '../shared/constants';

export type RuntimeEnv = Readonly<Record<string, string | boolean | undefined>>;
export type DeploymentEnvironment = 'local' | 'staging' | 'production';
export function hasUsableIntegrationValue(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && !/placeholder|replace[_-]?me|^your_|^todo|^<|^changeme/i.test(value.trim());
}
export function setting(value: unknown) { return hasUsableIntegrationValue(value) ? value.trim() : ''; }

export function readAnalyticsConfig(env: RuntimeEnv) {
  const baseUrl = setting(env.VITE_ANALYTICS_BASE_URL);
  const clientSecret = setting(env.VITE_ANALYTICS_CLIENT_SECRET);
  const disabledReason = env.VITE_ANALYTICS_ENABLED !== 'true' ? 'VITE_ANALYTICS_ENABLED is off'
    : !baseUrl ? 'VITE_ANALYTICS_BASE_URL is missing' : !clientSecret ? 'VITE_ANALYTICS_CLIENT_SECRET is missing' : null;
  const enabled = disabledReason === null;
  return { enabled, baseUrl, clientSecret, disabledReason,
    env: setting(env.VITE_ANALYTICS_ENV) || (env.DEV ? 'dev' : 'prod'), appId: PACKAGE_ID,
    queueStorageKey: ACCOUNT_PREFIX + ':analytics:v1', flushThreshold: 20, maxBatchSize: 30, maxQueuedEvents: 500, flushIntervalMs: 15000 };
}
export type AnalyticsConfig = ReturnType<typeof readAnalyticsConfig>;
