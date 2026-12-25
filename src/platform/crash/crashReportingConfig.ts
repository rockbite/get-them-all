import { hasUsableIntegrationValue, type DeploymentEnvironment, type RuntimeEnv } from '../runtimeConfig';

/** The slug in every BiteTrace release tag; scripts/upload-sourcemaps.mjs uses the same one. */
export const CRASH_RELEASE_SLUG = 'get-them-out';
export const DEFAULT_BITETRACE_ENDPOINT = 'https://bitetrace.rockbitegames.com';

export interface CrashReportingConfig {
  readonly enabled: boolean;
  readonly disabledReason: string | null;
  readonly endpoint: string;
  /** Client-scoped ingestion key; it ships in the bundle. The source-map token never does. */
  readonly publicKey: string;
  /** `get-them-out@<version>`; uploaded source maps are matched to crashes by this tag. */
  readonly release: string;
  readonly environment: string;
  readonly sampleRate: number;
}

/** Reads BiteTrace values; called only by readRuntimeConfig. */
export function readCrashReportingConfig(env: RuntimeEnv, deployment: DeploymentEnvironment, clientVersion: string): CrashReportingConfig {
  const publicKey = text(env.VITE_BITETRACE_PUBLIC_KEY);
  const endpoint = (text(env.VITE_BITETRACE_ENDPOINT) || DEFAULT_BITETRACE_ENDPOINT).replace(/\/+$/, '');
  let disabledReason: string | null = null;
  if (!hasUsableIntegrationValue(publicKey)) disabledReason = 'VITE_BITETRACE_PUBLIC_KEY is missing or a placeholder';
  else if (!/^https:\/\/[^/]/i.test(endpoint)) disabledReason = 'VITE_BITETRACE_ENDPOINT is not an https URL';
  return {
    enabled: disabledReason === null,
    disabledReason,
    endpoint,
    publicKey,
    release: `${CRASH_RELEASE_SLUG}@${clientVersion}`,
    environment: text(env.VITE_BITETRACE_ENVIRONMENT) || deployment,
    sampleRate: 1,
  };
}

function text(value: string | boolean | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}
