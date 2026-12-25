import type { ConsentNativePort, NativeConsentState } from './ConsentNativePort';
import type { PrivacyGate, PrivacyState, TrackingAuthorization } from './PrivacyGate';
import type { PrivacyConfig } from './privacyConfig';

/** The same gate owns boot, returning from offline play and opening Ad privacy. */
export class NativePrivacyGate implements PrivacyGate {
  private startup?: Promise<PrivacyState>;
  private current: PrivacyState | null = null;
  private interaction?: Promise<PrivacyState>;
  private readonly listeners = new Set<(state: PrivacyState) => void>();

  constructor(
    private readonly port: ConsentNativePort,
    readonly config: PrivacyConfig,
    private readonly platform: 'android' | 'ios',
    private readonly logger: Pick<Console, 'warn'>,
    private readonly settleLegal: () => Promise<boolean>,
  ) {}

  get state(): PrivacyState | null { return this.current; }

  // A service constructed after reconnect must see the latest choice, not the boot fallback.
  get ready(): Promise<PrivacyState> {
    return this.current ? Promise.resolve(this.current) : this.start();
  }

  start(): Promise<PrivacyState> {
    return this.startup ??= this.collect().then(state => this.current = state);
  }

  onChange(listener: (state: PrivacyState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  retry(): Promise<PrivacyState> {
    if (!this.current?.temporaryDenial) return this.ready;
    return this.update(() => this.collect());
  }

  showPrivacyOptions(): Promise<PrivacyState> {
    if (this.current?.temporaryDenial) return this.retry();
    return this.update(async () => {
      await this.ready;
      return this.apply(await this.port.showPrivacyOptions());
    });
  }

  async resetConsent(): Promise<PrivacyState> {
    if (this.interaction) throw new Error('Consent dialog busy. Try again after it closes.');
    if (!this.current || this.current.temporaryDenial) throw new Error('Reconnect before resetting consent.');
    // clearUserSession refreshes the same native SDK instance. Avoid a WebView reload and duplicate SDK starts.
    this.interaction = this.port.resetConsent().then(async () => {
      this.publish(await this.temporaryDenial());
      return this.publish(await this.resolveConsent(await this.port.getConsentState()));
    }).finally(() => { this.interaction = undefined; });
    return this.interaction;
  }

  private publish(state: PrivacyState): PrivacyState {
    if (state !== this.current) {
      this.current = state;
      for (const listener of this.listeners) listener(state);
    }
    return state;
  }

  private update(change: () => Promise<PrivacyState>): Promise<PrivacyState> {
    // Coalesce online/resume notifications and rapid taps while native UI is open.
    return this.interaction ??= change().then(state => this.publish(state)).catch(error => {
      this.logger.warn('[privacy] Keeping the previous decision after an incomplete update.', error);
      return this.ready;
    }).finally(() => { this.interaction = undefined; });
  }

  private async collect(): Promise<PrivacyState> {
    if (!await this.settleLegal()) return this.temporaryDenial();
    let state: NativeConsentState;
    try {
      // Usercentrics owns the timeout and cache. Never time out a visible consent form.
      state = await this.port.requestConsentInfo(this.config);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      // A device can be online while Usercentrics is unreachable. Only recover here,
      // before a form is shown, and never save a provider failure as a player choice.
      if (code === 'CONSENT_INIT_FAILED' || code === 'CONSENT_UPDATE_FAILED') {
        this.logger.warn('[privacy] Usercentrics unavailable. Applying temporary denial until retry.', code);
        return this.temporaryDenial();
      }
      if (code === 'OFFLINE' || (!code && globalThis.navigator?.onLine === false)) return this.temporaryDenial();
      throw error;
    }
    return this.resolveConsent(state);
  }

  private async resolveConsent(state: NativeConsentState): Promise<PrivacyState> {
    if (state.consentStatus === 'required') state = await this.port.showConsentFormIfRequired();
    return this.apply(state);
  }

  private async temporaryDenial(): Promise<PrivacyState> {
    if (this.current?.temporaryDenial) return this.current;
    await this.port.applyTemporaryDenial();
    return {
      flowCompleted: true, thirdPartySdkStartupAllowed: true, temporaryDenial: true,
      personalizedAdsAllowed: false, privacyOptionsRequired: true,
      tracking: this.platform === 'ios' ? 'not-determined' : 'unavailable',
    };
  }

  private async apply(consent: NativeConsentState): Promise<PrivacyState> {
    if (!consent.canRequestAds || (consent.consentStatus !== 'obtained' && consent.consentStatus !== 'not-required'))
      throw new Error('Usercentrics has no resolved decision');
    const allowed = consent.personalizedAdsAllowed === true;
    const tracking = await this.tracking(consent);
    await this.port.applyResolvedConsent();
    return {
      flowCompleted: true, thirdPartySdkStartupAllowed: true, personalizedAdsAllowed: allowed,
      tracking, privacyOptionsRequired: consent.privacyOptionsRequired,
    };
  }

  /** ATT is asked only after consent allows personalised ads. */
  private async tracking(consent: NativeConsentState): Promise<TrackingAuthorization> {
    if (this.platform !== 'ios') return 'unavailable';
    if (consent.personalizedAdsAllowed !== true || consent.tracking !== 'not-determined') return consent.tracking;
    try {
      const first = (await this.port.requestTracking()).tracking;
      if (first !== 'not-determined') return first;
      // iOS can decline to present while another dialog (such as Usercentrics) is closing. Try once more.
      await new Promise(resolve => setTimeout(resolve, 500));
      const again = await this.port.getConsentState();
      if (again.personalizedAdsAllowed === true && again.tracking === 'not-determined')
        return (await this.port.requestTracking()).tracking;
      return again.tracking;
    } catch (error) {
      this.logger.warn('[privacy] Tracking authorization request failed.', error);
      return consent.tracking;
    }
  }

  /** Retry an interrupted tracking prompt on return, after any active consent UI has finished. */
  foreground(): void {
    const state = this.current;
    if (this.platform !== 'ios' || this.interaction || !state || state.temporaryDenial
      || !state.personalizedAdsAllowed || state.tracking !== 'not-determined') return;
    void this.update(async () => this.apply(await this.port.getConsentState()));
  }
}
