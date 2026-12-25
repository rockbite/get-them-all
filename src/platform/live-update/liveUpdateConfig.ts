import type { RuntimeEnv } from '../runtimeConfig';

export interface LiveUpdateConfig {
  /**
   * Off only when a build opts out with VITE_LIVE_UPDATE_ENABLED=false. The Capawesome app id is
   * native config (capacitor.config.ts at `cap sync`); a binary without one disables itself at runtime.
   */
  readonly enabled: boolean;
  readonly disabledReason: string | null;
  /** Startup budget for ready + compatibility checks + fetching the latest bundle. */
  readonly decisionTimeoutMs: number;
  /** Startup budget for downloading a mandatory bundle; after it, boot continues and it applies next launch. */
  readonly downloadTimeoutMs: number;
  /** Minimum time between checks; resume checks inside this window are skipped. */
  readonly resumeThrottleMs: number;
}

export function readLiveUpdateConfig(env: RuntimeEnv): LiveUpdateConfig {
  const flag = typeof env.VITE_LIVE_UPDATE_ENABLED === 'string' ? env.VITE_LIVE_UPDATE_ENABLED.trim() : '';
  if (flag !== '' && flag !== 'true' && flag !== 'false')
    throw new Error(`VITE_LIVE_UPDATE_ENABLED must be "true", "false" or empty; got "${flag}".`);
  return {
    enabled: flag !== 'false',
    disabledReason: flag === 'false' ? 'VITE_LIVE_UPDATE_ENABLED is "false"' : null,
    decisionTimeoutMs: 5_000,
    downloadTimeoutMs: 60_000,
    resumeThrottleMs: 15 * 60_000,
  };
}
