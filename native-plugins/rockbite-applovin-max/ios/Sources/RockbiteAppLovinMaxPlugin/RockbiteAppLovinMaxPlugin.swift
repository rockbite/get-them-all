import AppLovinSDK
import Capacitor
import FirebaseAnalytics
import Foundation

/**
 * AppLovin MAX for Get Them Out. JS (src/platform/ads/AdsService.ts) calls initialize only after our own
 * consent flow (Usercentrics, then eligible ATT) allowed it, so MAX's built-in terms/privacy flow stays off. All state
 * lives on the main thread; one fullscreen ad at a time.
 */
@objc(RockbiteAppLovinMaxPlugin)
public class RockbiteAppLovinMaxPlugin: CAPPlugin, CAPBridgedPlugin, MARewardedAdDelegate, MAAdRevenueDelegate {
    public let identifier = "RockbiteAppLovinMaxPlugin"
    public let jsName = "RockbiteAppLovinMax"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "initialize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setConsent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getConsentDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showMediationDebugger", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadRewarded", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isRewardedReady", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showRewarded", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPendingReward", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "acknowledgeReward", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadInterstitial", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isInterstitialReady", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showInterstitial", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "createBanner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showBanner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hideBanner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "destroyBanner", returnType: CAPPluginReturnPromise)
    ]

    private static let recoveryKey = "getthemout.ads.earnedReward"
    private var initialized = false
    private var requestedConsent: Bool?
    private var initializeCalls: [CAPPluginCall] = []
    private var rewardedAds: [String: MARewardedAd] = [:]
    private var interstitialAds: [String: MAInterstitialAd] = [:]
    private var loadAttempts: [String: Int] = [:]
    private var rewardedCall: CAPPluginCall?
    private var rewardedUnit: String?
    private var rewardedRecord: [String: Any]?
    private var rewardEarned = false
    private var interstitialCall: CAPPluginCall?
    private var interstitialUnit: String?
    private lazy var banner = BannerController(
        emit: { [weak self] event, data in self?.notifyListeners(event, data: data) },
        revenue: { [weak self] ad, impression in self?.emitRevenue(ad, banner: impression) })

    @objc func initialize(_ call: CAPPluginCall) {
        guard let sdkKey = text(call.getString("sdkKey")) else { call.reject("sdkKey is required.", "SDK_KEY_MISSING"); return }
        DispatchQueue.main.async {
            if self.initialized { call.resolve(self.initializeResult()); return }
            self.initializeCalls.append(call)
            if self.initializeCalls.count > 1 { return }
            let sdk = ALSdk.shared()
            sdk.settings.termsAndPrivacyPolicyFlowSettings.isEnabled = false
            sdk.settings.isVerboseLoggingEnabled = call.getBool("verboseLogging") ?? false
            self.applyConsent(call)
            let testDevices = (call.getArray("testDeviceIds") as? [String]) ?? []
            let configuration = ALSdkInitializationConfiguration(sdkKey: sdkKey) { builder in
                builder.mediationProvider = ALMediationProviderMAX
                builder.testDeviceAdvertisingIdentifiers = testDevices
            }
            sdk.initialize(with: configuration) { _ in
                DispatchQueue.main.async {
                    self.initialized = true
                    let result = self.initializeResult()
                    self.initializeCalls.forEach { $0.resolve(result) }
                    self.initializeCalls.removeAll()
                }
            }
        }
    }

    @objc func setConsent(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.applyConsent(call)
            call.resolve()
        }
    }

    @objc func getConsentDiagnostics(_ call: CAPPluginCall) {
        guard Bundle.main.object(forInfoDictionaryKey: "CapawesomeLiveUpdateDefaultChannel") as? String == "dev" else {
            call.reject("Consent diagnostics require a dev build.", "DEBUG_ONLY")
            return
        }
        DispatchQueue.main.async {
            let consent: Bool? = ALPrivacySettings.isUserConsentSet() ? ALPrivacySettings.hasUserConsent() : nil
            call.resolve([
                "initialized": self.initialized,
                "hasUserConsent": consent ?? NSNull(),
                "requested": self.requestedConsent ?? NSNull()
            ])
        }
    }

    @objc func showMediationDebugger(_ call: CAPPluginCall) {
        guard requireInitialized(call) else { return }
        DispatchQueue.main.async { ALSdk.shared().showMediationDebugger(); call.resolve() }
    }

    // MARK: Rewarded

    @objc func loadRewarded(_ call: CAPPluginCall) {
        guard let unit = adUnit(call), requireInitialized(call) else { return }
        DispatchQueue.main.async { self.rewarded(unit).load(); call.resolve() }
    }

    @objc func isRewardedReady(_ call: CAPPluginCall) {
        guard let unit = adUnit(call) else { return }
        DispatchQueue.main.async { call.resolve(["ready": self.initialized && (self.rewardedAds[unit]?.isReady ?? false)]) }
    }

    @objc func showRewarded(_ call: CAPPluginCall) {
        guard let unit = adUnit(call), requireInitialized(call) else { return }
        guard let record = call.getObject("recovery"), text(record["transactionId"] as? String) != nil else {
            call.reject("recovery.transactionId is required."); return
        }
        let placement = call.getString("placement")
        DispatchQueue.main.async {
            if UserDefaults.standard.dictionary(forKey: Self.recoveryKey) != nil {
                call.reject("An earned reward is waiting to be granted.", "REWARD_RECOVERY_PENDING"); return
            }
            if self.fullscreenBusy { call.reject("A fullscreen ad is already showing.", "FULLSCREEN_AD_BUSY"); return }
            guard let ad = self.rewardedAds[unit], ad.isReady else { call.reject("Rewarded ad is not ready.", "NOT_READY"); return }
            self.rewardedCall = call
            self.rewardedUnit = unit
            self.rewardedRecord = record
            self.rewardEarned = false
            ad.show(forPlacement: placement, customData: nil, viewController: self.bridge?.viewController)
        }
    }

    @objc func getPendingReward(_ call: CAPPluginCall) {
        if let record = UserDefaults.standard.dictionary(forKey: Self.recoveryKey) { call.resolve(["reward": record]) } else { call.resolve() }
    }

    @objc func acknowledgeReward(_ call: CAPPluginCall) {
        if let record = UserDefaults.standard.dictionary(forKey: Self.recoveryKey),
           record["transactionId"] as? String == call.getString("transactionId") {
            UserDefaults.standard.removeObject(forKey: Self.recoveryKey)
        }
        call.resolve()
    }

    // MARK: Interstitial

    @objc func loadInterstitial(_ call: CAPPluginCall) {
        guard let unit = adUnit(call), requireInitialized(call) else { return }
        DispatchQueue.main.async { self.interstitial(unit).load(); call.resolve() }
    }

    @objc func isInterstitialReady(_ call: CAPPluginCall) {
        guard let unit = adUnit(call) else { return }
        DispatchQueue.main.async { call.resolve(["ready": self.initialized && (self.interstitialAds[unit]?.isReady ?? false)]) }
    }

    @objc func showInterstitial(_ call: CAPPluginCall) {
        guard let unit = adUnit(call), requireInitialized(call) else { return }
        let placement = call.getString("placement")
        DispatchQueue.main.async {
            if self.fullscreenBusy { call.reject("A fullscreen ad is already showing.", "FULLSCREEN_AD_BUSY"); return }
            guard let ad = self.interstitialAds[unit], ad.isReady else { call.reject("Interstitial ad is not ready.", "NOT_READY"); return }
            self.interstitialCall = call
            self.interstitialUnit = unit
            ad.show(forPlacement: placement, customData: nil, viewController: self.bridge?.viewController)
        }
    }

    // MARK: Banner

    @objc func createBanner(_ call: CAPPluginCall) {
        guard let unit = adUnit(call), requireInitialized(call) else { return }
        let placement = call.getString("placement") ?? ""
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController?.view else { call.reject("No view to attach the banner to."); return }
            self.banner.create(in: host, adUnitId: unit, placement: placement,
                               opportunityNumber: call.getInt("opportunityNumber"))
            call.resolve()
        }
    }

    @objc func showBanner(_ call: CAPPluginCall) { DispatchQueue.main.async { self.banner.show(); call.resolve() } }
    @objc func hideBanner(_ call: CAPPluginCall) { DispatchQueue.main.async { self.banner.hide(); call.resolve() } }
    @objc func destroyBanner(_ call: CAPPluginCall) { DispatchQueue.main.async { self.banner.destroy(); call.resolve() } }

    // MARK: MAX delegates (rewarded and interstitial share MAAdDelegate)

    public func didLoad(_ ad: MAAd) { loadAttempts[ad.adUnitIdentifier] = nil }

    public func didFailToLoadAd(forAdUnitIdentifier adUnitIdentifier: String, withError error: MAError) {
        // AppLovin's recommended back-off: retry after 2^n seconds, at most 64.
        let attempt = min(6, (loadAttempts[adUnitIdentifier] ?? 0) + 1)
        loadAttempts[adUnitIdentifier] = attempt
        DispatchQueue.main.asyncAfter(deadline: .now() + pow(2, Double(attempt))) {
            if let ad = self.rewardedAds[adUnitIdentifier] { ad.load() } else { self.interstitialAds[adUnitIdentifier]?.load() }
        }
    }

    public func didDisplay(_ ad: MAAd) {
        if isCurrentRewarded(ad) { fullscreen(true, "rewarded") } else if isCurrentInterstitial(ad) { fullscreen(true, "interstitial") }
    }

    public func didClick(_ ad: MAAd) {}

    public func didHide(_ ad: MAAd) {
        if isCurrentRewarded(ad) { finishRewarded(ad, error: nil) } else if isCurrentInterstitial(ad) { finishInterstitial(ad, error: nil) }
    }

    public func didFail(toDisplay ad: MAAd, withError error: MAError) {
        if isCurrentRewarded(ad) { finishRewarded(ad, error: error.message) } else if isCurrentInterstitial(ad) { finishInterstitial(ad, error: error.message) }
    }

    public func didRewardUser(for ad: MAAd, with reward: MAReward) {
        guard isCurrentRewarded(ad), let record = rewardedRecord else { return }
        rewardEarned = true
        // Persist before JS hears anything: the WebView may die before the grant is saved.
        UserDefaults.standard.set(record, forKey: Self.recoveryKey)
        notifyListeners("rewarded", data: record)
    }

    public func didPayRevenue(for ad: MAAd) { emitRevenue(ad) }

    // MARK: Internals

    private var fullscreenBusy: Bool { rewardedCall != nil || interstitialCall != nil }
    private func isCurrentRewarded(_ ad: MAAd) -> Bool { rewardedCall != nil && ad.adUnitIdentifier == rewardedUnit }
    private func isCurrentInterstitial(_ ad: MAAd) -> Bool { interstitialCall != nil && ad.adUnitIdentifier == interstitialUnit }

    private func rewarded(_ unit: String) -> MARewardedAd {
        if let ad = rewardedAds[unit] { return ad }
        let ad = MARewardedAd.shared(withAdUnitIdentifier: unit)
        ad.delegate = self
        ad.revenueDelegate = self
        rewardedAds[unit] = ad
        return ad
    }

    private func interstitial(_ unit: String) -> MAInterstitialAd {
        if let ad = interstitialAds[unit] { return ad }
        let ad = MAInterstitialAd(adUnitIdentifier: unit)
        ad.delegate = self
        ad.revenueDelegate = self
        interstitialAds[unit] = ad
        return ad
    }

    private func finishRewarded(_ ad: MAAd, error: String?) {
        let call = rewardedCall, unit = rewardedUnit
        rewardedCall = nil; rewardedUnit = nil; rewardedRecord = nil
        fullscreen(false, "rewarded")
        if let error { call?.reject(error, "SHOW_FAILED") } else { call?.resolve(["rewarded": rewardEarned, "ad": Self.adInfo(ad)]) }
        if let unit { rewarded(unit).load() }
    }

    private func finishInterstitial(_ ad: MAAd, error: String?) {
        let call = interstitialCall, unit = interstitialUnit
        interstitialCall = nil; interstitialUnit = nil
        fullscreen(false, "interstitial")
        if let error { call?.reject(error, "SHOW_FAILED") } else { call?.resolve(["shown": true, "ad": Self.adInfo(ad)]) }
        if let unit { interstitial(unit).load() }
    }

    private func emitRevenue(_ ad: MAAd, banner: [String: Any]? = nil) {
        let format = ad.format.isAdViewAd ? "banner" : ad.format == MAAdFormat.rewarded ? "rewarded" : "interstitial"
        let isTestAd = ALSdk.shared().configuration.isTestModeEnabled
        if !isTestAd && !ad.revenuePrecision.isEmpty &&
           ad.revenue.isFinite && ad.revenue >= 0 {
            Analytics.logEvent(AnalyticsEventAdImpression, parameters: [
                AnalyticsParameterAdPlatform: "AppLovin",
                AnalyticsParameterAdSource: ad.networkName,
                AnalyticsParameterAdUnitName: ad.adUnitIdentifier,
                AnalyticsParameterAdFormat: format,
                AnalyticsParameterValue: ad.revenue,
                AnalyticsParameterCurrency: "USD"
            ])
        }
        var event: [String: Any] = [
            "format": format,
            "adUnitId": ad.adUnitIdentifier,
            "networkName": ad.networkName,
            "placement": ad.placement ?? "",
            "revenue": ad.revenue,
            "precision": ad.revenuePrecision,
            "countryCode": ALSdk.shared().configuration.countryCode,
            "isTestAd": isTestAd
        ]
        if let banner { event["banner"] = banner }
        notifyListeners("adRevenue", data: event)
    }

    private func fullscreen(_ active: Bool, _ format: String) {
        var event: [String: Any] = ["active": active, "format": format]
        if active && format == "rewarded", let id = rewardedRecord?["transactionId"] as? String {
            event["transactionId"] = id
        }
        if active && format == "interstitial", let id = interstitialCall?.getString("transactionId") {
            event["transactionId"] = id
        }
        notifyListeners("fullscreenAd", data: event)
    }

    private func applyConsent(_ call: CAPPluginCall) {
        let consent = call.getBool("hasUserConsent")
        if let consent {
            requestedConsent = consent
            ALPrivacySettings.setHasUserConsent(consent)
        }
        MetaPrivacy.apply(hasUserConsent: consent)
    }

    private func requireInitialized(_ call: CAPPluginCall) -> Bool {
        if initialized { return true }
        call.reject("AppLovin MAX is not initialized.", "NOT_INITIALIZED")
        return false
    }

    private func initializeResult() -> [String: Any] {
        let config = ALSdk.shared().configuration
        return ["countryCode": config.countryCode, "testMode": config.isTestModeEnabled]
    }

    private func adUnit(_ call: CAPPluginCall) -> String? {
        if let unit = text(call.getString("adUnitId")) { return unit }
        call.reject("adUnitId is required.", "AD_UNIT_MISSING")
        return nil
    }

    static func adInfo(_ ad: MAAd) -> [String: Any] {
        ["adUnitId": ad.adUnitIdentifier, "networkName": ad.networkName, "placement": ad.placement ?? "", "revenue": ad.revenue]
    }

    private func text(_ value: String?) -> String? {
        guard let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else { return nil }
        return trimmed
    }
}
