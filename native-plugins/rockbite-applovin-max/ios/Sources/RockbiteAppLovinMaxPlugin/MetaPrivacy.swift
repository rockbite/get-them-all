import AppLovinSDK
import AppTrackingTransparency
import FBAudienceNetwork
import Foundation

/**
 * Meta Audience Network privacy flags. MAX passes its consent flag to Google but not to Meta, and
 * Meta does not read the TCF string, so we set Meta's Limited Data Use option ourselves, before MAX
 * initializes and again whenever consent changes (docs/platform/max-mediation.md).
 *
 * - Meta refused in the CMP’s Additional Consent string (Google ATP id 89), or no consent for
 *   personalised ads: LDU forced on (country 1 / state 1000, Meta's documented California values).
 * - Otherwise: LDU with country 0 / state 0, so Meta applies it wherever its geolocation says a US
 *   state privacy law needs it.
 *
 * Below iOS 17, Meta's advertiser-tracking flag requires both consent and ATT authorization; the
 * privacy gate asks ATT before MAX initializes, so the status is final by the time this runs.
 */
enum MetaPrivacy {
    /** Meta's id in Google's Ad Tech Providers list, as written by the CMP into IABTCF_AddtlConsent. */
    private static let metaAtpId = 89

    static func apply(hasUserConsent: Bool?) {
        let metaConsent = ALPrivacySettings.additionalConsentStatus(forIdentifier: metaAtpId)
        if metaConsent?.boolValue == false || hasUserConsent == false {
            FBAdSettings.setDataProcessingOptions(["LDU"], country: 1, state: 1000)
        } else {
            FBAdSettings.setDataProcessingOptions(["LDU"], country: 0, state: 0)
        }
        // Audience Network 6.15+ reads ATT itself on iOS 17+, where this setter is deprecated and ignored.
        if #unavailable(iOS 17.0) {
            FBAdSettings.setAdvertiserTrackingEnabled(hasUserConsent == true && metaConsent?.boolValue != false
                && ATTrackingManager.trackingAuthorizationStatus == .authorized)
        }
    }
}
