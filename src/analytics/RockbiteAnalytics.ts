import type { AnalyticsConfig } from '../platform/runtimeConfig';
import type { AnalyticsFetch } from './AnalyticsHttp';
import { playerAnalyticsParams } from './AnalyticsPlayerIdentity';
import type { AnalyticsEvents } from './AnalyticsEvents';
import { upgradeAnalyticsParams } from './UpgradeAnalytics';
import { requestRockbiteToken, sendRockbiteBatch, RockbiteBatchError,
  type AnalyticsParams, type RecordedAnalyticsEvent } from './RockbiteBatch';
export type { AnalyticsValue, AnalyticsParams, RecordedAnalyticsEvent } from './RockbiteBatch';

interface QueuedEvent extends RecordedAnalyticsEvent {
  readonly attempts: number;
}

export type EnqueueResult = 'queued' | 'duplicate' | 'disabled' | 'full' | 'storage-error';

interface QueueEnvelope { readonly schemaVersion: 1; readonly events: readonly QueuedEvent[]; readonly receiptIds?: readonly string[] }

export interface RockbiteAnalyticsDeps {
  readonly fetch: AnalyticsFetch;
  readonly storage: Pick<Storage, 'getItem' | 'setItem'>;
  readonly logger: Pick<Console, 'warn'>;
  readonly now: () => number;
  readonly createId: () => string;
  /** Sent with every event: app_package, platform, client_version and similar install-wide facts. */
  readonly baseParams: AnalyticsParams;
  readonly legacyInstallationId?: string;
}

const MAX_BACKOFF_MS = 5 * 60_000;

/**
 * Rockbite analytics transport: a persisted local queue, `/token` auth with the client secret,
 * and batched `/logEventsBatch` posts with bounded backoff and retained retries. Disabled config makes every call a no-op.
 */
export class RockbiteAnalytics implements AnalyticsEvents {
  sessionId: string;
  private readonly baseUrl: string;
  private userId: string | null = null;
  private token?: { userId: string; value: string };
  private readonly tokenRequests = new Map<string, Promise<string>>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight: Promise<void> | undefined;
  private failures = 0;
  private warnedFull = false;
  private retryAt = 0;
  private baseParams: AnalyticsParams;
  private context: () => AnalyticsParams = () => ({});
  private readonly lastCapture = new Map<string, number>();

  constructor(private readonly config: AnalyticsConfig, private readonly deps: RockbiteAnalyticsDeps) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.baseParams = deps.baseParams;
    this.sessionId = deps.createId();
    if (!config.enabled) deps.logger.warn(`Rockbite analytics disabled: ${config.disabledReason}. No events will be sent.`);
  }

  get enabled(): boolean { return this.config.enabled; }

  /** Install-wide facts that arrive after construction (the native build code); later events carry them. */
  addBaseParams(params: AnalyticsParams): void { this.baseParams = { ...this.baseParams, ...params }; }
  metadataParams(): AnalyticsParams { return { ...this.baseParams }; }

  /** Live gameplay state is read only when capturing an event, never while retrying it. */
  setContextProvider(context: () => AnalyticsParams): void { this.context = context; }

  capture(name: string, params: AnalyticsParams = {}, eventClientId = this.deps.createId(), time = this.deps.now()): RecordedAnalyticsEvent {
    // The receiver replaces same-name rows in the same millisecond. One frame can show several
    // offers or both debit and credit gems. Checkout intents become offer taps after validation.
    const stream = name === 'purchase_intent' ? 'offer' : name;
    if (stream === 'offer' || stream === 'gems' || stream === 'lte_quest' || stream === 'lte') {
      time = Math.max(time, (this.lastCapture.get(stream) ?? -1) + 1);
      this.lastCapture.set(stream, time);
    }
    return { eventClientId, name, time, env: this.config.env,
      params: this.eventParams(name, { ...this.baseParams, session_id: this.sessionId,
        ...(this.userId ? { user_id: this.userId } : {}), ...this.context(),
        local_time: time - new Date(time).getTimezoneOffset() * 60_000, ...params }) };
  }

  private eventParams(name: string, params: AnalyticsParams): AnalyticsParams {
    return playerAnalyticsParams(upgradeAnalyticsParams(name, params), this.deps.legacyInstallationId);
  }

  /** Replayable sources keep a receipt after delivery. One-shot callbacks need only the durable queue. */
  deliver(event: RecordedAnalyticsEvent, deduplicate: 'permanently' | 'while-queued' = 'permanently'): boolean {
    if (!event.params.user_id) return false;
    const result = deduplicate === 'while-queued' ? this.enqueue(event) : this.enqueueReceipt(event);
    return result === 'queued' || result === 'duplicate';
  }

  identify(userId: string): void {
    const next = userId.trim();
    if (!next) throw new Error('Rockbite analytics needs a non-empty user id.');
    this.userId = next;
    if (!this.config.enabled) return;
    this.timer ??= setInterval(() => { void this.flush(); }, this.config.flushIntervalMs);
    // A page-close or background flush must be a single request: a batch that first waits for /token
    // never leaves a closing page. So the token is fetched now, not at the first flush.
    void this.fetchToken(next, false).catch(error => this.deps.logger.warn('Rockbite analytics token request failed; the next flush retries.', error));
  }

  track(name: string, params: AnalyticsParams = {}): EnqueueResult {
    if (!this.config.enabled) return 'disabled';
    if (!this.userId) {
      this.deps.logger.warn(`Rockbite analytics skipped "${name}": identify() has not run.`);
      return 'storage-error';
    }
    return this.enqueue(this.capture(name, params));
  }

  /** Accept an already frozen source record. A refused enqueue never consumes its source receipt. */
  enqueue(event: RecordedAnalyticsEvent): EnqueueResult {
    if (!this.config.enabled) return 'disabled';
    try {
      const queue = this.readQueue();
      if (queue.some(row => row.eventClientId === event.eventClientId)) return 'duplicate';
      if (queue.length >= this.config.maxQueuedEvents) {
        if (!this.warnedFull) this.deps.logger.warn('Rockbite analytics queue is full; retain the source event and retry enqueue.');
        this.warnedFull = true;
        return 'full';
      }
      this.warnedFull = false;
      this.writeQueue([...queue, { ...event, params: this.eventParams(event.name, event.params), env: event.env ?? this.config.env, attempts: 0 }]);
      if (queue.length + 1 >= this.config.flushThreshold) void this.flush();
      return 'queued';
    } catch (error) {
      this.deps.logger.warn('Rockbite analytics enqueue failed; the source event was not acknowledged.', error);
      return 'storage-error';
    }
  }
  /** Persist receipt deduplication and the event in one write, before acknowledging the server. */
  trackReceipt(receiptId: string, name: string, params: AnalyticsParams): 'queued' | 'duplicate' | 'disabled' | 'failed' {
    return this.enqueueReceipt(this.capture(name, params, receiptId));
  }

  private enqueueReceipt(event: RecordedAnalyticsEvent): 'queued' | 'duplicate' | 'disabled' | 'failed' {
    if (!this.config.enabled) return 'disabled';
    if (!event.params.user_id) return 'failed';
    try {
      const queue = this.readQueue(), ids = this.receiptIds();
      if (ids.includes(event.eventClientId)) return 'duplicate';
      if (queue.length >= this.config.maxQueuedEvents) return 'failed';
      const queued: QueuedEvent = { ...event,
        params: this.eventParams(event.name, event.params), env: event.env ?? this.config.env, attempts: 0 };
      this.writeQueue([...queue, queued], [...ids, event.eventClientId]);
      if (queue.length + 1 >= this.config.flushThreshold) void this.flush();
      return 'queued';
    } catch (error) {
      this.deps.logger.warn('Rockbite analytics receipt enqueue failed; the source was not acknowledged.', error);
      return 'failed';
    }
  }
  private receiptIds(): readonly string[] {
    const raw = this.deps.storage.getItem(this.config.queueStorageKey);
    if (!raw) return [];
    const value = JSON.parse(raw) as QueueEnvelope;
    if (value.schemaVersion !== 1 || !Array.isArray(value.events) ||
        (value.receiptIds !== undefined && (!Array.isArray(value.receiptIds) || !value.receiptIds.every(id => typeof id === 'string'))))
      throw new Error('Rockbite analytics queue is unreadable; original storage retained for recovery.');
    return value.receiptIds ?? [];
  }

  /** Sends at most one batch. `keepalive` lets the request outlive a closing page. */
  flush(options: { keepalive?: boolean } = {}): Promise<void> {
    if (!this.config.enabled || !this.userId) return Promise.resolve();
    if (this.inFlight) return this.inFlight;
    if (this.deps.now() < this.retryAt) return Promise.resolve();
    this.inFlight = this.send(options.keepalive ?? false).finally(() => { this.inFlight = undefined; });
    return this.inFlight;
  }

  dispose(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  private async send(keepalive: boolean): Promise<void> {
    try {
      const queue = this.readQueue().map(row => ({ ...row, params: this.eventParams(row.name, row.params) }));
      const first = queue.find(row => typeof row.params.user_id === 'string' && row.params.user_id);
      const env = first?.env ?? this.config.env, userId = first?.params.user_id;
      if (typeof userId !== 'string') return;
      const batch = queue.filter(row => row.params.user_id === userId && (row.env ?? this.config.env) === env).slice(0, this.config.maxBatchSize);
      if (!batch.length) return;
      const ids = new Set(batch.map(event => event.eventClientId));
      const token = await this.fetchToken(userId, keepalive);
      // Attempts are diagnostics, never a reason to delete an unacknowledged event.
      this.writeQueue(this.readQueue().map(event => ids.has(event.eventClientId) ? { ...event, attempts: event.attempts + 1 } : event));
      const now = this.deps.now();
      const failed = await sendRockbiteBatch(this.deps.fetch, this.baseUrl, token, this.config.appId,
        env, batch, now, keepalive).catch(error => {
          if (error instanceof RockbiteBatchError && (error.status === 401 || error.status === 403) &&
              this.token?.userId === userId) this.token = undefined;
          throw error;
        });
      this.writeQueue(this.readQueue().filter(event => !ids.has(event.eventClientId) || failed.has(event.eventClientId)));
      this.failures = failed.size ? this.failures + 1 : 0;
      this.retryAt = failed.size ? this.deps.now() + Math.min(this.config.flushIntervalMs * 2 ** Math.min(this.failures - 1, 10), MAX_BACKOFF_MS) : 0;
    } catch (error) {
      this.failures++;
      this.retryAt = this.deps.now() + Math.min(this.config.flushIntervalMs * 2 ** Math.min(this.failures - 1, 10), MAX_BACKOFF_MS);
      this.deps.logger.warn('Rockbite analytics flush failed; events stay queued for retry.', error);
    }
  }

  /** The cached token, or one shared request for it. */
  private fetchToken(userId: string, keepalive: boolean): Promise<string> {
    if (this.token?.userId === userId) return Promise.resolve(this.token.value);
    let request = this.tokenRequests.get(userId);
    if (!request) {
      request = this.requestToken(userId, keepalive).finally(() => { this.tokenRequests.delete(userId); });
      this.tokenRequests.set(userId, request);
    }
    return request;
  }

  private async requestToken(userId: string, keepalive: boolean): Promise<string> {
    const token = await requestRockbiteToken(this.deps.fetch, this.baseUrl, this.config.clientSecret, userId, keepalive);
    this.token = { userId, value: token };
    return token;
  }

  private readQueue(): QueuedEvent[] {
    const raw = this.deps.storage.getItem(this.config.queueStorageKey);
    if (!raw) return [];
    try {
      const envelope = JSON.parse(raw) as QueueEnvelope;
      if (envelope.schemaVersion === 1 && Array.isArray(envelope.events) && envelope.events.every(isQueuedEvent)) return envelope.events;
    } catch { /* reported below */ }
    throw new Error('Rockbite analytics queue is unreadable; original storage retained for recovery.');
  }

  private writeQueue(events: readonly QueuedEvent[], receiptIds = this.receiptIds()): void {
    const envelope: QueueEnvelope = { schemaVersion: 1, events, receiptIds };
    this.deps.storage.setItem(this.config.queueStorageKey, JSON.stringify(envelope));
  }
}

function isQueuedEvent(value: unknown): value is QueuedEvent {
  const event = value as Partial<QueuedEvent> | null;
  return !!event && typeof event.eventClientId === 'string' && typeof event.name === 'string'
    && typeof event.time === 'number' && typeof event.attempts === 'number'
    && typeof event.params === 'object' && event.params !== null;
}
