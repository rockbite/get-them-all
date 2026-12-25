package com.rockbite.mobile.applovinmax;

import com.applovin.sdk.AppLovinPrivacySettings;
import com.facebook.ads.AdSettings;

/**
 * Meta Audience Network privacy flags. MAX passes its consent flag to Google (npa) but not to Meta,
 * and Meta does not read the TCF string, so we set Meta's Limited Data Use option ourselves, before
 * MAX initializes and again whenever consent changes (docs/platform/max-mediation.md).
 *
 * - Meta refused in the CMP’s Additional Consent string (Google ATP id 89), or no consent for
 *   personalised ads: LDU forced on (country 1 / state 1000, Meta's documented California values).
 * - Otherwise: LDU with country 0 / state 0, so Meta applies it wherever its geolocation says a US
 *   state privacy law needs it.
 */
final class MetaPrivacy {
    /** Meta's id in Google's Ad Tech Providers list, as written by the CMP into IABTCF_AddtlConsent. */
    private static final int META_ATP_ID = 89;

    private MetaPrivacy() {}

    static void apply(Boolean hasUserConsent) {
        Boolean metaConsent = AppLovinPrivacySettings.getAdditionalConsentStatus(META_ATP_ID);
        if (Boolean.FALSE.equals(metaConsent) || Boolean.FALSE.equals(hasUserConsent)) {
            AdSettings.setDataProcessingOptions(new String[] {"LDU"}, 1, 1000);
        } else {
            AdSettings.setDataProcessingOptions(new String[] {"LDU"}, 0, 0);
        }
    }
}
