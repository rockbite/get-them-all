import { Counter, Gauge, Histogram, Registry } from '@prometheus-io/client';
import type { Pool } from 'pg';
import { RuntimeMetrics } from './runtime';
import type { BackupPhase } from './backups';
import type { DatabaseOperation, DatabasePhase } from './database';
import { clientVersionPattern } from '../platform/clientVersion';

export type Job = 'calendar_sweep' | 'reminder_sweep' | 'bucket_finalization';
export type CacheEvent = 'hit' | 'miss' | 'read_error' | 'write_error' | 'rebuild' | 'limiter_error';
type PoolStats = Pick<Pool, 'totalCount' | 'idleCount' | 'waitingCount'>;

/** Observes existing work only. Deliberately receives no query/Redis interface. */
export class BackendMetrics {
  readonly registry = new Registry();
  readonly contentType = this.registry.contentType;
  private readonly runtime = new RuntimeMetrics(this.registry, error => this.report(error));
  private readonly requests = new Counter({ name: 'et_http_requests_total', help: 'Completed HTTP requests; includes retries.',
    labelNames: ['method', 'route', 'status_class'], registers: [this.registry] });
  private readonly duration = new Histogram({ name: 'et_http_request_duration_seconds', help: 'Completed HTTP request latency.',
    labelNames: ['method', 'route'], buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5], registers: [this.registry] });
  private readonly inflight = new Gauge({ name: 'et_http_in_flight', help: 'HTTP requests currently being handled.', registers: [this.registry] });
  private readonly aborted = new Counter({ name: 'et_http_aborted_total', help: 'Connections closed before response completion.', registers: [this.registry] });
  private readonly pool = new Gauge({ name: 'et_db_pool_connections', help: 'Local pg pool state; waiting counts acquisition requests.',
    labelNames: ['state'], registers: [this.registry] });
  private readonly jobs = new Counter({ name: 'et_job_runs_total', help: 'Existing background job attempts, not unique rewards or buckets.',
    labelNames: ['task', 'outcome'], registers: [this.registry] });
  private readonly jobDuration = new Histogram({ name: 'et_job_duration_seconds', help: 'Background job attempt duration.',
    labelNames: ['task'], buckets: [0.01, 0.05, 0.1, 0.5, 1, 5, 15, 60], registers: [this.registry] });
  private readonly lastSuccess = new Gauge({ name: 'et_job_last_success_timestamp_seconds', help: 'Last successful job completion; zero means not yet completed in this process.',
    labelNames: ['task'], registers: [this.registry] });
  private readonly cache = new Counter({ name: 'et_cache_events_total', help: 'Existing leaderboard cache / rate limiter observations.',
    labelNames: ['event'], registers: [this.registry] });
  private readonly failures = new Counter({ name: 'et_metrics_observation_errors_total', help: 'Instrumentation failures isolated from gameplay.', registers: [this.registry] });
  private readonly refreshed = new Gauge({ name: 'et_metrics_snapshot_timestamp_seconds', help: 'Time of last successfully serialized in-memory snapshot.', registers: [this.registry] });
  private readonly refreshDuration = new Gauge({ name: 'et_metrics_snapshot_duration_seconds', help: 'Duration of the preceding snapshot refresh.', registers: [this.registry] });
  private readonly backupVersions = new Set<string>();
  private readonly backupPhases = new Histogram({ name: 'et_backup_phase_duration_seconds', help: 'Backup stage time at the API. Write includes driver serialization, locks and triggers.',
    labelNames: ['client_version', 'platform', 'phase'], buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 120], registers: [this.registry] });
  private readonly backupDuration = new Histogram({ name: 'et_backup_duration_seconds', help: 'Backup time from API receipt to response or disconnect; excludes upstream proxy buffering.',
    labelNames: ['client_version', 'platform', 'outcome'], buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 120], registers: [this.registry] });
  private readonly backupBytes = new Histogram({ name: 'et_backup_body_bytes', help: 'Declared content length or bytes received, split by parsed vs incomplete bodies.',
    labelNames: ['client_version', 'platform', 'kind'], buckets: [1024, 4096, 16384, 65536, 262144, 1048576, 4194304], registers: [this.registry] });
  private readonly backupPending = new Histogram({ name: 'et_backup_pending_analytics_events', help: 'Pending analytics events in parsed backup bodies. Fixed clients omit these events.',
    labelNames: ['client_version', 'platform'], buckets: [0, 1, 10, 100, 1000, 10000], registers: [this.registry] });
  private readonly backupInflight = new Gauge({ name: 'et_backup_in_flight', help: 'Backup requests currently open at this API.', registers: [this.registry] });
  private readonly campaignReports = new Counter({ name: 'et_campaign_reports_total',
    help: 'Campaign decisions after request validation.', labelNames: ['result'], registers: [this.registry] });
  private readonly scoreReports = new Counter({ name: 'et_score_reports_total',
    help: 'Committed event score reports.', labelNames: ['result'], registers: [this.registry] });
  private readonly databaseDuration = new Histogram({ name: 'et_database_phase_duration_seconds',
    help: 'API-observed database duration. Query includes driver/network/server time; work includes application work inside a transaction.',
    labelNames: ['operation', 'phase', 'outcome'], buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5], registers: [this.registry] });
  private timer?: ReturnType<typeof setInterval>;
  private refreshing = false;
  private closed = false;
  private snapshot = '';
  private nextWarning = 0;

  constructor(private readonly db: PoolStats, private readonly warn: (error: unknown) => void) {
    for (const result of ['updated', 'skipped', 'rejected']) this.campaignReports.labels(result).inc(0);
    for (const result of ['accepted', 'unchanged']) this.scoreReports.labels(result).inc(0);
    for (const job of ['calendar_sweep', 'reminder_sweep', 'bucket_finalization'] as const) {
      for (const outcome of ['success', 'failure']) this.jobs.labels(job, outcome).inc(0);
      this.lastSuccess.labels(job).set(0);
    }
    for (const event of ['hit', 'miss', 'read_error', 'write_error', 'rebuild', 'limiter_error'] as const)
      this.cache.labels(event).inc(0);
  }

  /** Monitoring is fail-open for gameplay, with a visible counter and throttled diagnostic. */
  private observe(work: () => void) {
    try { work(); } catch (error) { this.report(error); }
  }

  private report(error: unknown) {
    try {
      this.failures.inc();
      if (Date.now() >= this.nextWarning) {
        this.nextWarning = Date.now() + 60000;
        this.warn(error);
      }
    } catch { /* Even a failed diagnostic must not change a player's transaction. */ }
  }

  beginRequest() { this.observe(() => this.inflight.inc()); }
  endRequest() { this.observe(() => this.inflight.dec()); }
  abortRequest() { this.observe(() => this.aborted.inc()); }

  http(method: string, route: string, status: number, seconds: number) {
    this.observe(() => {
      this.requests.labels(method, route, `${Math.floor(status / 100)}xx`).inc();
      this.duration.labels(method, route).observe(seconds);
    });
  }

  job(job: Job, outcome: 'success' | 'failure', started: number) {
    this.observe(() => {
      this.jobs.labels(job, outcome).inc();
      this.jobDuration.labels(job).observe((performance.now() - started) / 1000);
      if (outcome === 'success') this.lastSuccess.labels(job).set(Date.now() / 1000);
    });
  }

  cacheEvent(event: CacheEvent) { this.observe(() => this.cache.labels(event).inc()); }

  campaignReport(result: 'updated' | 'skipped' | 'rejected') {
    this.observe(() => this.campaignReports.labels(result).inc());
  }

  scoreReport(result: 'accepted' | 'unchanged') {
    this.observe(() => this.scoreReports.labels(result).inc());
  }

  databasePhase(operation: DatabaseOperation, phase: DatabasePhase, outcome: 'success' | 'error', seconds: number) {
    this.observe(() => this.databaseDuration.labels(operation, phase, outcome).observe(seconds));
  }

  // Headers are untrusted: bound version cardinality per process, with overflow
  // grouped explicitly instead of allowing arbitrary strings into Prometheus.
  backupVersion(raw: unknown) {
    if (typeof raw !== 'string' || !clientVersionPattern.test(raw)) return 'unknown';
    if (this.backupVersions.has(raw)) return raw;
    if (this.backupVersions.size >= 16) return 'other';
    this.backupVersions.add(raw);
    return raw;
  }
  backupStarted(version: string, platform: string, declared?: number) {
    this.observe(() => {
      this.backupInflight.inc();
      if (declared !== undefined) this.backupBytes.labels(version, platform, 'declared').observe(declared);
    });
  }
  backupPhase(version: string, platform: string, phase: BackupPhase, seconds: number) {
    this.observe(() => this.backupPhases.labels(version, platform, phase).observe(seconds));
  }
  backupPendingAnalytics(version: string, platform: string, count: number) {
    this.observe(() => this.backupPending.labels(version, platform).observe(count));
  }
  backupFinished(version: string, platform: string, outcome: string, seconds: number, bytes: number, complete: boolean) {
    this.observe(() => {
      this.backupInflight.dec();
      this.backupDuration.labels(version, platform, outcome).observe(seconds);
      this.backupBytes.labels(version, platform, complete ? 'complete' : 'incomplete').observe(bytes);
    });
  }

  async start() {
    await this.refresh();
    this.timer = setInterval(() => { void this.refresh(); }, 15000);
    this.timer.unref();
  }

  /** Runs once per interval, never on a scrape. There is no datastore I/O here. */
  async refresh() {
    if (this.refreshing || this.closed) return;
    this.refreshing = true;
    const started = performance.now();
    try {
      this.runtime.sample();
      this.pool.labels('used').set(this.db.totalCount - this.db.idleCount);
      this.pool.labels('idle').set(this.db.idleCount);
      this.pool.labels('waiting').set(this.db.waitingCount);
      this.refreshed.set(Date.now() / 1000);
      this.snapshot = await this.registry.metrics();
      this.refreshDuration.set((performance.now() - started) / 1000);
    } catch (error) { this.report(error); }
    finally { this.refreshing = false; }
  }

  read() { return this.snapshot; }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    this.runtime.close();
  }
}
