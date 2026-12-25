package com.rockbite.mobile.applovinmax;

import android.os.Bundle;
import com.applovin.mediation.MaxAd;
import com.applovin.sdk.AppLovinSdkConfiguration;
import com.getcapacitor.JSObject;
import com.google.firebase.analytics.FirebaseAnalytics;
import java.util.function.BiConsumer;

final class MaxAdRevenue {
    private MaxAdRevenue() {}

    static void report(String format, MaxAd ad, AppLovinSdkConfiguration config,
                       BiConsumer<String, JSObject> notifyBridge, BiConsumer<String, Bundle> logAnalytics) {
        double revenue = ad.getRevenue();
        String precision = ad.getRevenuePrecision();
        boolean isTestAd = config.isTestModeEnabled();
        JSObject event = new JSObject();
        event.put("format", format);
        event.put("adUnitId", ad.getAdUnitId());
        event.put("networkName", ad.getNetworkName());
        event.put("placement", ad.getPlacement() == null ? "" : ad.getPlacement());
        event.put("revenue", revenue);
        event.put("precision", precision);
        event.put("countryCode", config.getCountryCode());
        event.put("isTestAd", isTestAd);
        notifyBridge.accept("adRevenue", event);

        // MAX uses an empty precision for invalid revenue. A valid fill can earn zero.
        if (isTestAd || precision == null || precision.isEmpty() || !Double.isFinite(revenue) || revenue < 0) return;
        Bundle impression = new Bundle();
        impression.putString(FirebaseAnalytics.Param.AD_PLATFORM, "AppLovin");
        impression.putString(FirebaseAnalytics.Param.AD_SOURCE, ad.getNetworkName());
        impression.putString(FirebaseAnalytics.Param.AD_UNIT_NAME, ad.getAdUnitId());
        impression.putString(FirebaseAnalytics.Param.AD_FORMAT, format);
        impression.putDouble(FirebaseAnalytics.Param.VALUE, revenue);
        impression.putString(FirebaseAnalytics.Param.CURRENCY, "USD");
        logAnalytics.accept(FirebaseAnalytics.Event.AD_IMPRESSION, impression);
    }
}
