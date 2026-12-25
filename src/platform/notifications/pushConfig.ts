import { hasUsableIntegrationValue, type RuntimeEnv } from '../runtimeConfig';

/**
 * Firebase client identifiers for iOS, copied from GoogleService-Info.plist. They are public
 * app identifiers (not secrets); Android reads the same project from google-services.json.
 */
export interface FirebaseIosOptions {
  readonly googleAppId: string;
  readonly gcmSenderId: string;
  readonly apiKey: string;
  readonly projectId: string;
}

export interface PushConfig {
  /** Remote push may register. Local reminders never depend on this. */
  readonly enabled: boolean;
  /** Why push is off; logged once at startup when push was requested but is unusable. */
  readonly disabledReason: string | null;
  /** Null when any iOS value is missing; iOS push then stays off with a warning. */
  readonly firebaseIos: FirebaseIosOptions | null;
}

export function readPushConfig(env: RuntimeEnv): PushConfig {
  const value = (key: string) => (typeof env[key] === 'string' ? (env[key] as string).trim() : '');
  const ios = {
    googleAppId: value('VITE_FIREBASE_IOS_APP_ID'),
    gcmSenderId: value('VITE_FIREBASE_SENDER_ID'),
    apiKey: value('VITE_FIREBASE_API_KEY'),
    projectId: value('VITE_FIREBASE_PROJECT_ID'),
  };
  const firebaseIos = Object.values(ios).every(hasUsableIntegrationValue) ? ios : null;
  const disabledReason = value('VITE_PUSH_ENABLED') !== 'true' ? 'VITE_PUSH_ENABLED is not "true"' : null;
  return { enabled: disabledReason === null, disabledReason, firebaseIos };
}
