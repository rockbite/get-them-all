import AppTrackingTransparency
import Capacitor
import FirebaseAnalytics
import FirebaseCore
import Foundation
import Network
import UIKit
import Usercentrics
import UsercentricsUI

@objc(RockbitePrivacyPlugin)
public class RockbitePrivacyPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RockbitePrivacyPlugin"
    public let jsName = "RockbitePrivacy"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestConsentInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showConsentFormIfRequired", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showPrivacyOptions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getConsentDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getConsentState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "applyTemporaryDenial", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "applyResolvedConsent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestTracking", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resetConsent", returnType: CAPPluginReturnPromise)
    ]

    private enum Status: String {
        case unknown, required, obtained
        case exempt = "not-required"

        var resolved: Bool { self == .obtained || self == .exempt }
    }

    private var status = Status.unknown
    private var decision = AnalyticsConsent.denied
    private var reportedServices: AnalyticsConsent?
    private var collectionRequested: Bool?
    private var firebaseDenialRequested = false
    private var banner: UsercentricsBanner?

    @objc func requestConsentInfo(_ call: CAPPluginCall) {
        // Dev TestFlight archives use the Release compiler configuration and the dev channel.
        let dev = Bundle.main.object(forInfoDictionaryKey: "CapawesomeLiveUpdateDefaultChannel") as? String == "dev"
        let testSettings = dev ? call.getString("settingsId") : nil
        let testLaunch = testSettings?.isEmpty == false
        let id = call.getString("rulesetId")?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard testLaunch || !id.isEmpty else {
            call.reject("Missing Usercentrics ruleset.", "RULESET_MISSING")
            return
        }
        whenActive {
            if self.status != .unknown {
                call.resolve(self.state())
                return
            }
            let options = UsercentricsOptions()
            if testLaunch, let testSettings { options.settingsId = testSettings }
            else { options.ruleSetId = id }
            options.defaultLanguage = "en"
            options.version = "latest"
            options.consentMediation = true
            options.timeoutMillis = 10_000
            options.initTimeoutMillis = 10_000
            options.loggerLevel = call.getBool("debug") == true ? .debug : .error
            UsercentricsCore.configure(options: options)
            UsercentricsCore.isReady(onSuccess: { ready in
                DispatchQueue.main.async {
                    self.record(ready, testLaunch: testLaunch)
                    call.resolve(self.state())
                }
            }, onFailure: { error in
                // The SDK can wrap transport errors without preserving the URL error domain.
                let monitor = NWPathMonitor()
                monitor.pathUpdateHandler = { path in
                    monitor.cancel()
                    monitor.pathUpdateHandler = nil
                    let offline = path.status != .satisfied || Self.isNetworkFailure(error as NSError)
                    call.reject(error.localizedDescription, offline ? "OFFLINE" : "CONSENT_UPDATE_FAILED")
                }
                monitor.start(queue: .main)
            })
        }
    }

    private static func isNetworkFailure(_ error: NSError) -> Bool {
        if error.domain == NSURLErrorDomain {
            return [NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost,
                    NSURLErrorTimedOut, NSURLErrorCannotConnectToHost, NSURLErrorCannotFindHost,
                    NSURLErrorDNSLookupFailed, NSURLErrorDataNotAllowed].contains(error.code)
        }
        guard let cause = error.userInfo[NSUnderlyingErrorKey] as? NSError else { return false }
        return isNetworkFailure(cause)
    }

    private func record(_ ready: UsercentricsReadyStatus, testLaunch: Bool = false) {
        if ready.geolocationRuleset?.bannerRequiredAtLocation == false {
            status = .exempt
        } else {
            status = (testLaunch || ready.shouldCollectConsent) ? .required : .obtained
        }
        let reported = services(ready.consents)
        reportedServices = reported
        decision = status.resolved ? reported : .denied
    }

    private func services(_ consents: [UsercentricsServiceConsent]) -> AnalyticsConsent {
        AnalyticsConsent(
            exempt: status == .exempt,
            analytics: consents.first { $0.templateId == "diWdt4yLB" }?.status,
            advertising: consents.first { $0.templateId == "GqhZxB-iiydzEk" }?.status,
            appLovin: consents.first { $0.templateId == "fHczTMzX8" }?.status
        )
    }

    @objc func showConsentFormIfRequired(_ call: CAPPluginCall) {
        showBanner(call, firstLayer: true)
    }

    @objc func showPrivacyOptions(_ call: CAPPluginCall) {
        showBanner(call, firstLayer: false)
    }

    private func showBanner(_ call: CAPPluginCall, firstLayer: Bool) {
        whenActive {
            guard self.status != .unknown else {
                call.reject("Usercentrics is not ready.", "CONSENT_NOT_READY")
                return
            }
            if firstLayer && self.status != .required {
                call.resolve(self.state())
                return
            }
            guard self.banner == nil, let host = self.bridge?.viewController else {
                call.reject("Cannot present the consent form.", "CONSENT_FORM_FAILED")
                return
            }
            let banner = UsercentricsBanner()
            self.banner = banner
            let complete: (UsercentricsConsentUserResponse) -> Void = { response in
                DispatchQueue.main.async {
                    self.banner = nil
                    guard response.userInteraction != .noInteraction else {
                        call.reject("Consent dialog dismissed.", "CONSENT_DISMISSED")
                        return
                    }
                    if self.status != .exempt { self.status = .obtained }
                    let reported = self.services(response.consents)
                    self.reportedServices = reported
                    self.decision = response.userInteraction == .denyAll ? .denied : reported
                    call.resolve(self.state())
                }
            }
            if firstLayer {
                banner.showFirstLayer(hostView: host, completionHandler: complete)
            } else {
                banner.showSecondLayer(hostView: host, completionHandler: complete)
            }
        }
    }

    @objc func getConsentDiagnostics(_ call: CAPPluginCall) {
        guard Bundle.main.object(forInfoDictionaryKey: "CapawesomeLiveUpdateDefaultChannel") as? String == "dev" else {
            call.reject("Consent diagnostics require a dev build.", "DEBUG_ONLY")
            return
        }
        DispatchQueue.main.async {
            let ready = self.status != .unknown
            let id = ready ? UsercentricsCore.shared.getCMPData().settings.settingsId : nil
            let bits = self.purposes
            let valid = bits.count >= 4 && bits.allSatisfy { $0 == "0" || $0 == "1" }
            let defaults = UserDefaults.standard
            let current = self.state()
            let result: [String: Any] = [
                "ready": ready, "status": self.status.rawValue, "settingsId": id ?? NSNull(),
                "analyticsService": self.reportedServices?.analytics ?? NSNull(),
                "advertisingService": self.reportedServices?.advertising ?? NSNull(),
                "appLovinService": self.reportedServices?.appLovin ?? NSNull(),
                "gdprApplies": current["gdprApplies"] ?? NSNull(),
                "tcfPresent": !(defaults.string(forKey: "IABTCF_TCString") ?? "").isEmpty,
                "purposes": valid ? String(bits.prefix(4)) : "",
                "tracking": self.trackingStatus(),
                "collectionRequested": self.collectionRequested ?? NSNull(),
                "firebaseDenialRequested": self.firebaseDenialRequested
            ]
            call.resolve(result)
        }
    }

    @objc func getConsentState(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(self.state()) }
    }

    @objc func applyTemporaryDenial(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            // Leave the CMP session untouched so a reconnect can restore the real choice.
            self.applyFirebase(temporary: true)
            call.resolve()
        }
    }

    @objc func applyResolvedConsent(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.status.resolved else {
                call.reject("No resolved consent.", "CONSENT_NOT_READY")
                return
            }
            self.applyFirebase(temporary: false)
            call.resolve()
        }
    }

    private func applyFirebase(temporary: Bool) {
        if FirebaseApp.app() == nil { FirebaseApp.configure() }
        // Usercentrics mediates the purpose signals for real decisions.
        if temporary {
            Analytics.setConsent([
                .analyticsStorage: .denied, .adStorage: .denied,
                .adUserData: .denied, .adPersonalization: .denied
            ])
        }
        let collect = !temporary && decision.analyticsAllowed
        collectionRequested = collect
        firebaseDenialRequested = temporary
        Analytics.setAnalyticsCollectionEnabled(collect)
    }

    @objc func requestTracking(_ call: CAPPluginCall) {
        whenActive {
            guard ATTrackingManager.trackingAuthorizationStatus == .notDetermined else {
                call.resolve(["tracking": self.trackingStatus()])
                return
            }
            ATTrackingManager.requestTrackingAuthorization { _ in
                DispatchQueue.main.async { call.resolve(["tracking": self.trackingStatus()]) }
            }
        }
    }

    private func whenActive(_ action: @escaping () -> Void) {
        DispatchQueue.main.async {
            if UIApplication.shared.applicationState == .active {
                action()
                return
            }
            var token: NSObjectProtocol?
            token = NotificationCenter.default.addObserver(
                forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
            ) { _ in
                if let token { NotificationCenter.default.removeObserver(token) }
                action()
            }
        }
    }

    @objc func resetConsent(_ call: CAPPluginCall) {
        whenActive {
            guard self.status != .unknown else {
                call.reject("Usercentrics is not ready.", "CONSENT_NOT_READY")
                return
            }
            UsercentricsCore.shared.clearUserSession(onSuccess: { ready in
                DispatchQueue.main.async {
                    self.record(ready)
                    if FirebaseApp.app() != nil { self.applyFirebase(temporary: true) }
                    call.resolve()
                }
            }, onError: { error in
                call.reject(error.localizedDescription, "CONSENT_RESET_FAILED")
            })
        }
    }

    private var purposes: String {
        UserDefaults.standard.string(forKey: "IABTCF_PurposeConsents") ?? ""
    }

    private func state() -> [String: Any] {
        let defaults = UserDefaults.standard
        let gdpr: Any = defaults.object(forKey: "IABTCF_gdprApplies") == nil ? NSNull() : defaults.integer(forKey: "IABTCF_gdprApplies") == 1
        return [
            "canRequestAds": status.resolved,
            "personalizedAdsAllowed": status.resolved && decision.personalizedAdsAllowed(purposes),
            "privacyOptionsRequired": status == .required || status == .obtained,
            "consentStatus": status.rawValue,
            "gdprApplies": gdpr,
            "purposeConsents": purposes,
            "tracking": trackingStatus()
        ]
    }

    private func trackingStatus() -> String {
        switch ATTrackingManager.trackingAuthorizationStatus {
        case .authorized: return "authorized"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "not-determined"
        @unknown default: return "not-determined"
        }
    }
}
