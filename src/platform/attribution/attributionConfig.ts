import { hasUsableIntegrationValue, type DeploymentEnvironment, type RuntimeEnv } from '../runtimeConfig';


/** Public App Store id only. The SDK credential is supplied at build time. */
export const GAME_APPSFLYER_IDS: { readonly devKey: string; readonly iosAppId: string } = { devKey: '', iosAppId: '' };

export interface AttributionConfig {
  /** False when the dev key is missing or a placeholder; the iOS app id is checked per platform at start. */
  readonly enabled: boolean;
  readonly disabledReason: string | null;
  readonly devKey: string;
  /** Numeric App Store id ("1234567890", without the "id" prefix). Required on iOS only. */
  readonly iosAppId: string;
  /** Verbose SDK logging outside production. */
  readonly debug: boolean;
  /** iOS receipt environment; independent of debug logging for TestFlight builds. */
  readonly receiptValidationSandbox: boolean;
  /** iOS: how long the SDK holds the first launch event while ATT is still undetermined. */
  readonly attWaitSeconds: number;
}

const ATT_WAIT_SECONDS = 10;

/** Called only by readRuntimeConfig. Client SDK credentials remain extractable from the bundle. */
export function readAttributionConfig(env: RuntimeEnv, deployment: DeploymentEnvironment, defaults = GAME_APPSFLYER_IDS): AttributionConfig {
  const devKey = text(env.VITE_APPSFLYER_DEV_KEY) || defaults.devKey;
  const iosAppId = (text(env.VITE_APPSFLYER_IOS_APP_ID) || defaults.iosAppId).replace(/^id/i, '');
  const usable = hasUsableIntegrationValue(devKey);
  const explicitlyDisabled = text(env.VITE_APPSFLYER_ENABLED) === 'false';
  const sandbox = text(env.VITE_APPSFLYER_RECEIPT_SANDBOX);
  if (sandbox && sandbox !== 'true' && sandbox !== 'false') throw Error('VITE_APPSFLYER_RECEIPT_SANDBOX must be true or false');
  return {
    enabled: usable && !explicitlyDisabled,
    disabledReason: explicitlyDisabled ? 'VITE_APPSFLYER_ENABLED is false'
      : usable ? null : 'VITE_APPSFLYER_DEV_KEY is missing or a placeholder',
    devKey,
    iosAppId: hasUsableIntegrationValue(iosAppId) && /^\d+$/.test(iosAppId) && !/^0+$/.test(iosAppId) ? iosAppId : '',
    debug: deployment !== 'production',
    receiptValidationSandbox: sandbox ? sandbox === 'true' : deployment !== 'production',
    attWaitSeconds: ATT_WAIT_SECONDS,
  };
}

function text(value: string | boolean | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}
