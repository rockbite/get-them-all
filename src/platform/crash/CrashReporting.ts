import { init, type BiteTraceClient, type EventHint } from './bitetrace';
import type { BiteTraceEvent } from './bitetrace/contracts';
import type { CrashReportingConfig } from './crashReportingConfig';

const MAX_UNIQUE_REPORTS_PER_SESSION = 32;
let client: BiteTraceClient | null = null;

export interface CrashReportingContext {
  /** 'android' | 'ios' | 'web'; native builds report as the "capacitor" platform. */
  readonly platform: string;
  readonly logger: Pick<Console, 'warn'>;
  /** Tests only; the browser fetch is used otherwise. */
  readonly fetch?: typeof fetch;
}

/**
 * Starts BiteTrace: window `error` and `unhandledrejection` hooks plus `captureCrash` for errors the
 * game catches only to show a message. Without a usable public key it stays off with one warning.
 * Call it first in main.ts so boot failures are reported too.
 */
export function initializeCrashReporting(config: CrashReportingConfig, context: CrashReportingContext): boolean {
  closeCrashReporting();
  if (!config.enabled) {
    context.logger.warn(`Crash reporting disabled: ${config.disabledReason}. No crash reports will be sent.`);
    return false;
  }
  client = init({
    endpoint: config.endpoint,
    publicKey: config.publicKey,
    release: config.release,
    environment: config.environment,
    platform: context.platform === 'web' ? 'browser' : 'capacitor',
    sampleRate: config.sampleRate,
    beforeSend: createCrashDeduplicator(),
    ...(context.fetch ? { fetch: context.fetch } : {}),
  });
  client.setTag('os_platform', context.platform);
  return true;
}

export function crashReportingEnabled(): boolean { return client !== null; }

/** Reports a failure that was caught to render a useful message. Returns the event id, or null when off. */
export function captureCrash(error: unknown, hint?: EventHint): string | null {
  return client?.captureException(error, hint) ?? null;
}

/** The analytics install id, so a crash can be matched to that player's analytics rows. */
export function setCrashUser(id: string): void { client?.setUser(id.trim() ? { id: id.trim() } : null); }

export async function flushCrashReports(): Promise<void> { await client?.flush(); }

export function closeCrashReporting(): void { client?.close(); client = null; }

/**
 * One report per distinct failure per app session: a throwing frame loop would otherwise send a
 * request every frame. Ids, timestamps and breadcrumbs are left out of the signature on purpose.
 */
export function createCrashDeduplicator(): (event: BiteTraceEvent) => BiteTraceEvent | null {
  const reported = new Set<string>();
  return event => {
    const signature = JSON.stringify([event.fingerprint ?? null, event.exception?.type ?? '', event.exception?.value ?? event.message ?? '',
      event.exception?.mechanism ?? '', event.exception?.stacktrace?.raw ?? '']);
    if (reported.has(signature) || reported.size >= MAX_UNIQUE_REPORTS_PER_SESSION) return null;
    reported.add(signature);
    return event;
  };
}
