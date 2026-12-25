import { attributionDeadline } from './AttributionDeadline';
import type { AFConsentOptions } from 'appsflyer-capacitor-plugin';
import type { PrivacyGate, PrivacyState } from '../privacy/PrivacyGate';
import type { AdRevenueReport, AttributionPort, PurchaseReport } from './AttributionPort';
import type { AttributionConfig } from './attributionConfig';
import { AttributionOutbox, type AttributionIntent } from './AttributionOutbox';
import { attributionHash, type AttributionProofVault } from './AttributionProofVault';
import { uniqueId } from '../UniqueId';
import { uniquePayerValues } from '../../analytics/UniquePayerEvent';

/**
 * The slice of `appsflyer-capacitor-plugin` this service calls; tests pass a fake.
 * Methods the plugin declares as "return none" (TCF, customer id, ad revenue) resolve to a callback id
 * instead of a promise, so they are awaited inside try/catch and never chained with `.then`/`.catch`.
 */
export interface AppsFlyerBridge {
  stop?(options: { stop: boolean }): Promise<unknown>;
  initSDK(options: {
    devKey: string; appID: string; isDebug: boolean; manualStart: boolean;
    waitForATTUserAuthorization?: number; useReceiptValidationSandbox: boolean;
    registerConversionListener: boolean; registerOnAppOpenAttribution: boolean; registerOnDeepLink: boolean;
  }): Promise<unknown>;
  startSDK(): Promise<unknown>;
  getAppsFlyerUID?(): Promise<{ uid: string }>;
  enableTCFDataCollection(options: { shouldEnableTCFDataCollection: boolean }): unknown;
  setConsentDataV2?(options: AFConsentOptions): unknown;
  setCustomerUserId(options: { cuid: string }): unknown;
  logEvent(options: { eventName: string; eventValue: Record<string, string | number | boolean> }): Promise<unknown>;
  logAdRevenue(data: {
    monetizationNetwork: string; mediationNetwork: 'applovin_max'; currencyIso4217Code: string;
    revenue: number; additionalParameters: Record<string, string>;
  }): unknown;
  validateAndLogInAppPurchaseV2(data: {
    purchaseDetails: { purchaseType: 'one_time_purchase'; purchaseToken: string; productId: string };
    additionalParameters?: Record<string, string>;
  }): Promise<unknown>;
}

export interface AppsFlyerAttributionOptions {
  readonly config: AttributionConfig;
  readonly platform: 'android' | 'ios' | 'web';
  readonly privacy: PrivacyGate;
  /** Stable game identity shared with Rockbite analytics. */
  readonly customerUserId: string;
  /** Null when the plugin is not available (web). */
  readonly bridge: AppsFlyerBridge | null;
  /** Durable intent index and SDK handoff receipts. Raw purchase proofs use proofVault. */
  readonly storage: Pick<Storage, 'getItem' | 'setItem'>;
  readonly storageKey: string;
  readonly logger: Pick<Console, 'info' | 'warn'>;
  readonly proofVault?: AttributionProofVault;
  readonly createId?: () => string;
}

type Phase = 'waiting' | 'starting' | 'running' | 'blocked' | 'off';

/** Durable capture is independent of initialization and native handoff promises. */
export class AppsFlyerAttribution implements AttributionPort {
  private phase: Phase = 'waiting';
  private readonly outbox: AttributionOutbox;
  private readonly active = new Set<string>();
  private readonly capturing = new Map<string, Promise<boolean>>();
  private readonly idListeners = new Set<(id: string) => void>();
  private customerUserId: string;
  private initialCustomerUserId?: string;
  private readonly identityBinding: string;
  private attributionId?: string;
  private idRequest?: Promise<void>;
  private privacyState?: PrivacyState;
  private appliedPrivacy?: PrivacyState;
  private manualDenial = false;
  private stopPrivacy?: () => void;
  private disposed = false;
  private identityReady = false;
  private initialized = false;
  private consentChange: Promise<void> = Promise.resolve();
  private pumping = false;
  readonly started: Promise<boolean>;

  constructor(private readonly options: AppsFlyerAttributionOptions) {
    this.customerUserId = options.customerUserId;
    this.initialCustomerUserId = options.customerUserId || undefined;
    this.identityBinding = (options.createId ?? uniqueId)();
    this.outbox = new AttributionOutbox(options.storage, `${options.storageKey}.outbox.v2`);
    try { this.outbox.recoverInterrupted(); }
    catch (error) { options.logger.warn('AppsFlyer outbox needs recovery.', error); }
    this.stopPrivacy = options.privacy.onChange?.(state => this.updatePrivacy(state));
    this.started = this.start();
  }

  setCustomerUserId(id: string): void {
    const next = id.trim();
    if (!next || next === this.customerUserId) return;
    this.initialCustomerUserId ??= next;
    this.outbox.bind(this.identityBinding, this.initialCustomerUserId);
    this.customerUserId = next;
    this.identityReady = false;
    this.flush();
  }
  onAttributionId(listener: (id: string) => void): () => void {
    this.idListeners.add(listener);
    if (this.attributionId) listener(this.attributionId);
    return () => this.idListeners.delete(listener);
  }
  logEvent(name: string, values: Readonly<Record<string, string | number | boolean>> = {}): void {
    this.enqueueEvent((this.options.createId ?? uniqueId)(), name, values);
  }
  enqueueEvent(id: string, name: string, values: Readonly<Record<string, string | number | boolean>>): boolean {
    return this.enqueue({ id: `event:${id}`, kind: 'event', payload: { eventName: name, eventValue: { ...values } }, cuid: this.customerUserId });
  }
  logAdRevenue(report: AdRevenueReport): void {
    if (!(report.revenueUsd > 0) || !Number.isFinite(report.revenueUsd)) return;
    const additionalParameters: Record<string, string> = { ad_unit: report.adUnitId, ad_type: report.format, placement: report.placement };
    if (report.country) additionalParameters.country = report.country;
    if (report.precision) additionalParameters.precision = report.precision;
    this.enqueue({ id: `revenue:${(this.options.createId ?? uniqueId)()}`, kind: 'revenue', cuid: this.customerUserId,
      payload: { monetizationNetwork: report.network, mediationNetwork: 'applovin_max', currencyIso4217Code: 'USD',
        revenue: report.revenueUsd, additionalParameters } });
  }

  /** Durable capture only. Store validation/revenue remains owned by the single V2 route. */
  logPurchase(report: PurchaseReport): Promise<boolean> {
    if (this.phase === 'off') return Promise.resolve(true);
    if (!this.customerUserId) return Promise.resolve(false);
    const token = report.platform === 'android' ? report.receipt?.trim() : report.transactionId.trim();
    if (!token || !report.productId.trim()) {
      this.options.logger.warn('AppsFlyer purchase cannot be queued: store identity or product is missing.');
      return Promise.resolve(false);
    }
    const id = `purchase:${report.platform}:${attributionHash(token)}`;
    const capturing = this.capturing.get(id);
    if (capturing) return capturing;
    const cuid = report.customerUserId ?? this.customerUserId;
    const work = (async () => {
      try {
        if (this.outbox.has(id)) {
          // USD accounting can resolve after the independent V2 report was captured.
          const firstPayer = this.firstPayerIntent(report, cuid);
          if (firstPayer) { this.outbox.enqueue(firstPayer); this.flush(); }
          return true;
        }
        // Old claim-before-call markers are not proof of delivery. Retain that ambiguity without replaying revenue.
        const legacy: unknown = JSON.parse(this.options.storage.getItem(this.options.storageKey) ?? '[]');
        if (Array.isArray(legacy) && legacy.includes(`${report.platform}:${report.transactionId || token}`)) {
          this.outbox.enqueue({ id, kind: 'purchase', cuid, payload: {} });
          this.outbox.settle(id, 'uncertain', 'Legacy pre-submission marker; receipt was never verified.');
          return true;
        }
        if (!this.options.proofVault) throw new Error('Protected attribution receipt storage is unavailable.');
        // The secure write precedes the index. Billing retains store recovery if either write fails.
        await this.options.proofVault.save(id, { ...report });
        const intents: Omit<AttributionIntent, 'state'>[] = [{ id, kind: 'purchase', cuid, payload: {} }];
        const firstPayer = this.firstPayerIntent(report, cuid);
        if (firstPayer) intents.push(firstPayer);
        this.outbox.enqueue(...intents);
        this.flush();
        return true;
      } catch (error) {
        this.options.logger.warn('AppsFlyer purchase capture failed; retain the unfinished store receipt.', error);
        return false;
      }
    })().finally(() => this.capturing.delete(id));
    this.capturing.set(id, work);
    return work;
  }

  flush(): void {
    if (this.disposed || this.privacyState?.thirdPartySdkStartupAllowed === false) return;
    if (this.phase === 'waiting') { void this.start(); return; }
    if (this.phase !== 'running' || this.pumping || !this.maySubmit()) return;
    void this.readAttributionId();
    this.pumping = true;
    void this.pump().finally(() => { this.pumping = false; });
  }
  dispose(): void { this.disposed = true; this.stopPrivacy?.(); this.idListeners.clear(); }
  diagnostics() { return this.outbox.read(); }

  /** The last completed bridge request. Neither TCF dispatch nor a launch confirms an uploaded payload. */
  consentDiagnostics() {
    const last = this.appliedPrivacy;
    return {
      phase: this.phase,
      tcf: last?.thirdPartySdkStartupAllowed ? !last.temporaryDenial : null,
      manualDenial: this.manualDenial,
      pending: this.phase !== 'off' && last !== this.privacyState,
    };
  }

  private firstPayerIntent(purchase: PurchaseReport, cuid: string): Omit<AttributionIntent, 'state'> | undefined {
    if (!purchase.firstPayment) return undefined;
    const data = this.outbox.read();
    // Preserve pre-existing per-player claims when moving to installation-wide reporting.
    const isFirstPayer = (id: string) => id === 'event:unique_pu' || id.startsWith('event:unique_pu:');
    if (Object.keys(data.receipts).some(isFirstPayer) || data.pending.some(row => isFirstPayer(row.id))) return undefined;
    const values = purchase.firstPaymentEvent ?? uniquePayerValues(purchase.productId);
    return { id: 'event:unique_pu', cuid, kind: 'event', payload: { eventName: 'unique_pu', eventValue: {
      ...values, sku: purchase.productId,
      sku_group: purchase.skuGroup ?? (typeof values.sku_group === 'string' ? values.sku_group : uniquePayerValues(purchase.productId).sku_group),
    } } };
  }

  private enqueue(intent: Omit<AttributionIntent, 'state'>): boolean {
    if (this.phase === 'off') return true;
    try { this.outbox.enqueue({ ...intent, ...(!intent.cuid ? { identityBinding: this.identityBinding } : {}) }); this.flush(); return true; }
    catch (error) { this.options.logger.warn('AppsFlyer enqueue failed; retain the source intent.', error); return false; }
  }
  private updatePrivacy(state: PrivacyState): void {
    this.privacyState = state;
    if (this.phase === 'off' || this.disposed) return;
    if (this.phase === 'waiting' || this.phase === 'blocked') {
      this.phase = 'waiting';
      this.flush();
      return;
    }
    const bridge = this.options.bridge!;
    this.consentChange = this.consentChange.then(async () => {
      if (this.disposed || this.privacyState !== state) return;
      if (!state.thirdPartySdkStartupAllowed) {
        if (this.initialized) await bridge.stop?.({ stop: true });
      } else {
        if (state.temporaryDenial) {
          await bridge.enableTCFDataCollection({ shouldEnableTCFDataCollection: false });
          if (!bridge.setConsentDataV2) throw new Error('AppsFlyer manual consent is unavailable.');
          await bridge.setConsentDataV2({ isUserSubjectToGDPR: true, hasConsentForDataUsage: false,
            hasConsentForAdsPersonalization: false, hasConsentForAdStorage: false });
          this.manualDenial = true;
        } else {
          // Both native V2 bridges map omitted fields to null, removing the temporary overrides.
          if (this.manualDenial) await bridge.setConsentDataV2!({});
          await bridge.enableTCFDataCollection({ shouldEnableTCFDataCollection: true });
          this.manualDenial = false;
        }
        if (this.initialized && this.appliedPrivacy?.thirdPartySdkStartupAllowed === false)
          await bridge.stop?.({ stop: false });
      }
      this.appliedPrivacy = state;
      this.flush();
    }).catch(error => this.options.logger.warn('AppsFlyer consent update failed.', error));
  }

  private async consentReady(): Promise<boolean> {
    let current: Promise<void>;
    do {
      current = this.consentChange;
      await current;
    } while (current !== this.consentChange);
    return this.maySubmit();
  }

  private async start(): Promise<boolean> {
    if (this.disposed || this.phase === 'starting' || this.phase === 'off') return false;
    const { config, platform, bridge, logger } = this.options;
    const reason = !config.enabled ? config.disabledReason
      : platform === 'web' || !bridge ? 'it runs only in the native store app'
      : platform === 'ios' && !config.iosAppId ? 'VITE_APPSFLYER_IOS_APP_ID is missing or not a numeric App Store id' : null;
    if (reason) {
      this.phase = 'off'; logger.warn(`AppsFlyer disabled: ${reason}. No attribution data will be sent.`); return false;
    }
    if (!this.customerUserId) return false;
    this.phase = 'starting';
    const privacy = await this.options.privacy.ready;
    if (this.disposed) return false;
    const state = this.privacyState ?? privacy;
    if (!state.thirdPartySdkStartupAllowed) {
      this.phase = 'blocked'; logger.info('AppsFlyer not started: the privacy gate does not allow third-party SDKs.'); return false;
    }
    try {
      if (this.appliedPrivacy !== state) this.updatePrivacy(state);
      if (!await this.consentReady()) { this.phase = 'waiting'; return false; }
      await attributionDeadline(bridge!.initSDK({ devKey: config.devKey, appID: platform === 'ios' ? config.iosAppId : '',
        isDebug: config.debug, manualStart: true,
        ...(platform === 'ios' ? { waitForATTUserAuthorization: config.attWaitSeconds } : {}),
        useReceiptValidationSandbox: config.receiptValidationSandbox,
        registerConversionListener: true, registerOnAppOpenAttribution: false, registerOnDeepLink: false }));
      this.initialized = true;
      if (!await this.consentReady()) {
        await bridge!.stop?.({ stop: true });
        this.phase = 'blocked'; return false;
      }
      // The installation ID is local SDK state. A failed/offline launch request must
      // not prevent internal analytics from joining it once consent permits initialization.
      void this.readAttributionId();
      const user = this.customerUserId;
      await bridge!.setCustomerUserId({ cuid: user });
      if (this.customerUserId !== user) { this.phase = 'waiting'; return false; }
      this.identityReady = true;
      if (!await this.consentReady()) { this.phase = 'blocked'; return false; }
      const offlineIOS = platform === 'ios' && this.appliedPrivacy?.temporaryDenial;
      try {
        await attributionDeadline(bridge!.startSDK());
      } catch (error) {
        // The iOS plugin registers its foreground observer before the network launch request.
        // Retrying startSDK on every flush would install duplicate observers while offline.
        if (!offlineIOS) throw error;
        logger.warn('Offline AppsFlyer launch unconfirmed. The native SDK will retry on foreground.', error);
      }
    } catch (error) {
      this.phase = 'waiting'; this.identityReady = false;
      logger.warn('AppsFlyer failed to start; durable intents are retained for the next retry.', error);
      return false;
    }
    this.phase = 'running'; logger.info('AppsFlyer started.');
    // Startup never awaits delivery: a single stalled native event must not block later capture.
    this.flush();
    return true;
  }
  private readAttributionId(): Promise<void> {
    const bridge = this.options.bridge;
    if (this.attributionId || !this.maySubmit() || !bridge?.getAppsFlyerUID) return Promise.resolve();
    this.idRequest ??= (async () => {
      try {
        const result = await attributionDeadline(bridge.getAppsFlyerUID!());
        if (!this.maySubmit()) return;
        const id = result?.uid?.trim();
        if (!id) throw new Error('AppsFlyer returned an empty installation ID.');
        this.attributionId = id;
        for (const listener of this.idListeners) listener(id);
      } catch (error) { this.options.logger.warn('AppsFlyer ID is unavailable.', error); }
    })().finally(() => { this.idRequest = undefined; });
    return this.idRequest;
  }
  private maySubmit(): boolean {
    return !this.disposed && this.privacyState?.thirdPartySdkStartupAllowed === true
      && this.appliedPrivacy === this.privacyState;
  }
  private async pump(): Promise<void> {
    try {
      if (!this.identityReady) {
        const user = this.customerUserId;
        await this.options.bridge!.setCustomerUserId({ cuid: user });
        if (this.customerUserId !== user) return;
        this.identityReady = true;
      }
      for (const row of this.outbox.read().pending) {
        if (this.active.size >= 4) break;
        // Never relabel another player's pending events with the current customer ID.
        if (row.state !== 'pending' || row.cuid !== this.customerUserId || this.active.has(row.id)) continue;
        this.active.add(row.id);
        void this.deliver(row).then(progressed => {
          this.active.delete(row.id);
          if (progressed) queueMicrotask(() => this.flush());
        });
      }
    } catch (error) { this.options.logger.warn('AppsFlyer delivery paused; pending intents retained.', error); }
  }
  private async deliver(row: AttributionIntent): Promise<boolean> {
    const bridge = this.options.bridge!;
    let submitted = false;
    try {
      const purchase = row.kind === 'purchase' ? await this.options.proofVault!.load(row.id) : undefined;
      if (row.kind === 'purchase' && (!purchase || !['android', 'ios'].includes(purchase.platform) ||
        !purchase.productId?.trim() || !(purchase.platform === 'android' ? purchase.receipt?.trim() : purchase.transactionId?.trim())))
        throw new Error('Protected attribution receipt is invalid; retain the pending intent.');
      if (!this.maySubmit() || row.cuid !== this.customerUserId) return false;
      this.outbox.submitting(row.id);
      submitted = true;
      if (purchase) {
        const token = purchase.platform === 'android' ? purchase.receipt! : purchase.transactionId;
        const additionalParameters: Record<string, string> = {};
        if (purchase.transactionId) additionalParameters.transaction_id = purchase.transactionId;
        if (purchase.price !== undefined) additionalParameters.price = String(purchase.price);
        if (purchase.currency) additionalParameters.currency = purchase.currency;
        // V2 derives af_revenue/af_currency from the validated store transaction. These custom
        // parameters do not override that amount; never add a parallel manual af_purchase.
        const result = await attributionDeadline(bridge.validateAndLogInAppPurchaseV2({
          purchaseDetails: { purchaseType: 'one_time_purchase', purchaseToken: token, productId: purchase.productId }, additionalParameters }));
        const verdict = validationVerdict(result, token);
        this.outbox.settle(row.id, verdict === 'validated' ? 'submitted' : 'uncertain', verdict ?? 'Unreadable validation response',
          // Retain recovery of protected proofs captured before first-payer enqueue moved to capture.
          verdict === 'validated' ? this.firstPayerIntent(purchase, row.cuid) : undefined);
        this.options.logger.info(`AppsFlyer purchase validation for ${purchase.productId}: ${verdict ?? 'uncertain'}.`);
        if (verdict === 'validated') void this.options.proofVault!.remove(row.id)
          .catch(() => this.options.logger.warn('AppsFlyer protected receipt cleanup needs retry.'));
      } else if (row.kind === 'event') {
        await attributionDeadline(bridge.logEvent(row.payload as Parameters<AppsFlyerBridge['logEvent']>[0]));
        this.outbox.settle(row.id, 'submitted');
      } else {
        await bridge.logAdRevenue(row.payload as Parameters<AppsFlyerBridge['logAdRevenue']>[0]);
        this.outbox.settle(row.id, 'submitted');
      }
    } catch (error) {
      // A rejected/timed-out bridge promise can follow native acceptance. Do not create duplicate revenue/events.
      if (submitted) {
        try { this.outbox.settle(row.id, 'uncertain', 'Native submission failed or acknowledgement was lost; reconcile before retry.'); }
        catch { /* submitting remains durable; next launch classifies it as uncertain */ }
      }
      this.options.logger.warn(`AppsFlyer ${row.kind} ${submitted ? 'handoff is uncertain' : 'remains pending'}.`, error);
    }
    return submitted;
  }
}

/**
 * The SDK keys its answer by purchase token. On Android the nested map arrives as the string
 * `{result=true, ...}` (org.json serializes a Java Map with toString), so both shapes are read.
 */
export function validationVerdict(result: unknown, token: string): 'validated' | 'rejected' | null {
  if (!result || typeof result !== 'object') return null;
  const record = result as Record<string, unknown>;
  const keyed = record[token];
  const flag = typeof record.result === 'boolean' ? record.result
    : keyed && typeof keyed === 'object' && typeof (keyed as Record<string, unknown>).result === 'boolean' ? (keyed as Record<string, boolean>).result
    : typeof keyed === 'string' ? mapStringFlag(keyed)
    : undefined;
  return flag === undefined ? null : flag ? 'validated' : 'rejected';
}

function mapStringFlag(value: string): boolean | undefined {
  // Only the map's own top-level `result`, never one nested in `product_purchase`.
  const match = /^\{result=(true|false)[,}]/.exec(value.trim());
  return match ? match[1] === 'true' : undefined;
}
