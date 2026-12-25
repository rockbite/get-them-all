import { hasUsableIntegrationValue } from '../runtimeConfig';
import { evaluateBundle, isStaleAfterStoreUpdate, type InstalledApp } from './bundlePolicy';
import type { LiveUpdateConfig } from './liveUpdateConfig';
import type { DownloadableBundle, LiveUpdatePort } from './LiveUpdatePort';
import { approvedRelease, matchesApproval } from './liveUpdateApproval';

export type LiveUpdateStatus =
  | { readonly phase: 'checking' }
  | { readonly phase: 'downloading'; readonly progress: number }
  | { readonly phase: 'restarting' };

export interface LiveUpdateLog {
  info(message: string, detail?: unknown): void;
  warn(message: string, detail?: unknown): void;
}

export interface LiveUpdateServiceOptions {
  readonly platform: InstalledApp['platform'];
  readonly clientVersion: string;
  readonly nativeBand: InstalledApp['nativeBand'];
  readonly config: Pick<LiveUpdateConfig, 'decisionTimeoutMs' | 'downloadTimeoutMs' | 'resumeThrottleMs'>;
  readonly log: LiveUpdateLog;
  readonly fetchStatus: (signal: AbortSignal) => Promise<unknown>;
  readonly privacyAllowed: () => Promise<boolean>;
  readonly installationId: string;
  readonly now?: () => number;
}

type Decision =
  | { readonly kind: 'none' }
  | { readonly kind: 'reset' }
  | { readonly kind: 'apply'; readonly bundleId: string; readonly mandatory: boolean; readonly download: DownloadableBundle | null };

const NONE: Decision = { kind: 'none' };
const TIMED_OUT = Symbol('timed out');

/**
 * Capawesome live updates with autoUpdateStrategy "none": the game decides when to check and apply.
 * Startup: a mandatory bundle downloads behind the loading screen and reloads into it; an optional
 * one downloads in the background and starts on the next cold launch. Every step is time-boxed, so
 * a slow network or plugin never holds the boot. Resume: throttled, downloads in the background;
 * a mandatory bundle reloads at the following resume (the game force-saves when it backgrounds).
 */
export class LiveUpdateService {
  private readonly now: () => number;
  private readyOnce?: Promise<boolean>;
  private usableOnce?: Promise<boolean>;
  private started = false;
  private busy = false;
  private staging: Promise<void> | null = null;
  private lastCheckAt = Number.NEGATIVE_INFINITY;
  private reloadOnForeground = false;
  private providerPending = false;

  constructor(private readonly port: LiveUpdatePort, private readonly options: LiveUpdateServiceOptions) {
    this.now = options.now ?? Date.now;
  }

  /** Confirms the running bundle works so the plugin does not roll it back. Call as early as possible. */
  markReady(): Promise<boolean> {
    return this.readyOnce ??= this.port.ready().then(result => {
      if (result.rollback) this.options.log.warn('Rolled back to the previous bundle: the last one never became ready.', result);
      else this.options.log.info('Ready.', result);
      return true;
    }, error => {
      this.options.log.warn('ready() failed; live updates are off for this session.', error);
      return false;
    });
  }

  /** Resolves true when the WebView is reloading into another bundle: keep the loading screen and stop booting. */
  async startupCheck(onStatus: (status: LiveUpdateStatus) => void): Promise<boolean> {
    if (this.started || this.busy) return false;
    const { decisionTimeoutMs, downloadTimeoutMs } = this.options.config;
    this.busy = true;
    try {
      onStatus({ phase: 'checking' });
      const abort = new AbortController();
      const decision = await withTimeout(this.decideAtStartup(abort.signal), decisionTimeoutMs, () => abort.abort());
      if (decision === TIMED_OUT) {
        this.options.log.warn(`No update decision within ${decisionTimeoutMs} ms; starting the current bundle.`);
        return false;
      }
      if (decision.kind === 'reset') {
        onStatus({ phase: 'restarting' });
        await this.port.reset();
        await this.port.reload();
        return true;
      }
      if (decision.kind === 'none') return false;
      if (!decision.mandatory) {
        this.stageInBackground(decision);
        return false;
      }
      onStatus({ phase: 'downloading', progress: 0 });
      const staged = this.stage(decision, progress => onStatus({ phase: 'downloading', progress }));
      if (await withTimeout(staged, downloadTimeoutMs) === TIMED_OUT) {
        this.options.log.warn(`Bundle ${decision.bundleId} did not download within ${downloadTimeoutMs} ms; it applies on the next launch.`);
        this.trackStaging(staged, decision.bundleId);
        return false;
      }
      onStatus({ phase: 'restarting' });
      this.options.log.info(`Reloading into bundle ${decision.bundleId}.`);
      await this.port.reload();
      return true;
    } catch (error) {
      this.options.log.warn('Startup update check failed; starting the current bundle.', error);
      return false;
    } finally {
      this.busy = false;
      this.started = true;
    }
  }

  /** Called whenever the app returns to the foreground. */
  async onForeground(): Promise<void> {
    if (!this.started || this.busy || this.staging || this.providerPending) return;
    if (this.reloadOnForeground) {
      this.options.log.info('Reloading into the mandatory bundle staged during the last session.');
      this.reloadOnForeground = false;
      await this.port.reload().catch(error => this.options.log.warn('reload() failed.', error));
      return;
    }
    if (this.now() - this.lastCheckAt < this.options.config.resumeThrottleMs) return;
    this.busy = true;
    try {
      this.lastCheckAt = this.now();
      const abort = new AbortController();
      const decision = await withTimeout(this.decideAtStartup(abort.signal), this.options.config.decisionTimeoutMs, () => abort.abort());
      if (decision === TIMED_OUT) {
        this.options.log.warn('Resume update decision timed out; keeping the current bundle.');
        return;
      }
      if (decision.kind === 'reset') {
        await this.port.reset();
        return;
      }
      if (decision.kind !== 'apply') return;
      await this.stage(decision, () => {});
      this.reloadOnForeground = decision.mandatory;
      this.options.log.info(`Bundle ${decision.bundleId} is staged; it starts ${decision.mandatory ? 'at the next resume' : 'on the next launch'}.`);
    } catch (error) {
      this.options.log.warn('Resume update check failed.', error);
    } finally {
      this.busy = false;
    }
  }

  private async decideAtStartup(signal: AbortSignal): Promise<Decision> {
    if (!await this.usable()) return NONE;
    signal.throwIfAborted();
    this.lastCheckAt = this.now();
    const { current, app } = await this.installed();
    signal.throwIfAborted();
    if (current && isStaleAfterStoreUpdate(app)) {
      this.options.log.warn(`Bundle ${current} (${app.clientVersion}) is not newer than the store binary ${app.nativeVersionName}; resetting.`);
      return { kind: 'reset' };
    }
    return this.fetchDecision(current, app, signal);
  }

  /** ready() succeeded and the binary has a real Capawesome app id; warns once otherwise. */
  private usable(): Promise<boolean> {
    return this.usableOnce ??= (async () => {
      if (!await this.markReady()) return false;
      if (hasUsableIntegrationValue(await this.port.appId())) return true;
      this.options.log.warn('Disabled: the binary has no Capawesome app id. Set CAPAWESOME_LIVE_UPDATE_APP_ID before `cap sync`.');
      return false;
    })();
  }

  private async installed(): Promise<{ current: string | null; app: InstalledApp }> {
    const [current, nativeVersionName, nativeBuild] = await Promise.all([
      this.port.currentBundleId(), this.port.nativeVersionName(), this.port.nativeBuild(),
    ]);
    const { platform, clientVersion, nativeBand } = this.options;
    return { current, app: { platform, clientVersion, nativeBand, nativeVersionName, nativeBuild } };
  }

  private async fetchDecision(current: string | null, app: InstalledApp, signal: AbortSignal): Promise<Decision> {
    const [body, channel, next, blocked] = await Promise.all([
      this.options.fetchStatus(signal), this.port.channel(), this.port.nextBundleId(), this.port.blockedBundleIds(),
    ]);
    signal.throwIfAborted();
    const release = approvedRelease(body, app, current, channel, next, blocked, this.options.installationId, this.now());
    if (!release) {
      this.options.log.info('Server gate skipped provider contact: no eligible approved release.');
      return NONE;
    }
    if (!await this.options.privacyAllowed()) return NONE;
    signal.throwIfAborted();
    if (Date.parse(release.expiresAt) <= this.now() || this.providerPending) return NONE;
    this.providerPending = true;
    let latest;
    try { latest = await this.port.fetchLatestBundle(); }
    finally { this.providerPending = false; }
    signal.throwIfAborted();
    if (Date.parse(release.expiresAt) <= this.now() || !matchesApproval(latest, release)) {
      this.options.log.warn('Provider metadata did not match the approved release; no bundle will be applied.');
      return NONE;
    }
    const verdict = evaluateBundle(latest, current, app);
    if (verdict.kind === 'none') return NONE;
    if (verdict.kind === 'skip') {
      this.options.log.warn(`Skipped bundle ${verdict.bundleId}: ${verdict.reason} (${verdict.detail}).`);
      return NONE;
    }
    const downloaded = await this.port.downloadedBundleIds();
    signal.throwIfAborted();
    if (downloaded.includes(verdict.bundleId)) return { kind: 'apply', bundleId: verdict.bundleId, mandatory: verdict.mandatory, download: null };
    const url = latest.downloadUrl?.trim();
    if (!url || (latest.artifactType !== 'zip' && latest.artifactType !== 'manifest')) {
      this.options.log.warn(`Skipped bundle ${verdict.bundleId}: download metadata is incomplete.`);
      return NONE;
    }
    const download = { bundleId: verdict.bundleId, artifactType: latest.artifactType, url, checksum: latest.checksum, signature: latest.signature };
    return { kind: 'apply', bundleId: verdict.bundleId, mandatory: verdict.mandatory, download };
  }

  private async stage(decision: Extract<Decision, { kind: 'apply' }>, onProgress: (progress: number) => void): Promise<void> {
    if (decision.download) await this.port.download(decision.download, onProgress);
    await this.port.setNextBundle(decision.bundleId);
  }

  private stageInBackground(decision: Extract<Decision, { kind: 'apply' }>): void {
    this.trackStaging(this.stage(decision, () => {}), decision.bundleId);
  }

  private trackStaging(staging: Promise<void>, bundleId: string): void {
    this.staging = staging
      .then(() => this.options.log.info(`Bundle ${bundleId} is staged; it starts on the next launch.`))
      .catch(error => this.options.log.warn(`Background download of bundle ${bundleId} failed.`, error))
      .finally(() => { this.staging = null; });
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number, cancel?: () => void): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>(resolve => { timer = setTimeout(() => { resolve(TIMED_OUT); cancel?.(); }, ms); });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
