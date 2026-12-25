package com.rockbite.mobile.applovinmax;

import android.os.Bundle;
import com.applovin.mediation.MaxAd;
import com.applovin.mediation.MaxAdWaterfallInfo;
import com.applovin.sdk.AppLovinSdkConfiguration;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import static org.junit.Assert.*;
import static org.mockito.Mockito.*;

public class MaxAdRevenueTest {
    private final MaxAd ad = mock(MaxAd.class);
    private final AppLovinSdkConfiguration config = mock(AppLovinSdkConfiguration.class);

    @Test
    public void correlatesWrappedCallbacksByWaterfallWinnerAndSeparatesRefreshedFills() {
        BannerImpressions impressions = new BannerImpressions();
        MaxAd paid = mock(MaxAd.class), winner = mock(MaxAd.class), refresh = mock(MaxAd.class);
        MaxAdWaterfallInfo first = mock(MaxAdWaterfallInfo.class), wrapped = mock(MaxAdWaterfallInfo.class);
        when(ad.getWaterfall()).thenReturn(first);
        when(paid.getWaterfall()).thenReturn(wrapped);
        when(first.getLoadedAd()).thenReturn(winner);
        when(wrapped.getLoadedAd()).thenReturn(winner);
        try (var objects = mockConstruction(JSObject.class)) {
            JSObject presentation = impressions.data(ad, 7);
            assertSame(presentation, impressions.data(paid, 8));
            assertNotSame(presentation, impressions.data(refresh, 8));
            verify(presentation).put("opportunityNumber", 7);
            verify(presentation, never()).put("opportunityNumber", 8);
        }
    }

    @Test
    public void reportsOneUsdImpressionAndPreservesTheAttributionEventForEveryFormat() {
        when(ad.getNetworkName()).thenReturn("Example network");
        when(ad.getAdUnitId()).thenReturn("unit-123");
        when(ad.getPlacement()).thenReturn("station");
        when(ad.getRevenuePrecision()).thenReturn("exact");
        when(config.getCountryCode()).thenReturn("US");
        for (String format : List.of("banner", "rewarded", "interstitial")) {
            double revenue = format.equals("banner") ? 0 : 0.0145;
            when(ad.getRevenue()).thenReturn(revenue);
            try (var bundles = mockConstruction(Bundle.class); var objects = mockConstruction(JSObject.class)) {
                List<String> calls = new ArrayList<>();
                MaxAdRevenue.report(format, ad, config, (name, event) -> {
                    calls.add(name);
                    verify(event).put("format", format);
                    verify(event).put("adUnitId", "unit-123");
                    verify(event).put("networkName", "Example network");
                    verify(event).put("placement", "station");
                    verify(event).put("revenue", revenue);
                    verify(event).put("precision", "exact");
                    verify(event).put("countryCode", "US");
                    verify(event).put("isTestAd", false);
                }, (name, event) -> {
                    calls.add(name);
                    verify(event).putString("ad_platform", "AppLovin");
                    verify(event).putString("ad_source", "Example network");
                    verify(event).putString("ad_unit_name", "unit-123");
                    verify(event).putString("ad_format", format);
                    verify(event).putDouble("value", revenue);
                    verify(event).putString("currency", "USD");
                });
                assertEquals(List.of("adRevenue", "ad_impression"), calls);
            }
        }
    }

    @Test
    public void keepsTheBridgeCallbackAndSkipsGa4ForTestOrInvalidRevenue() {
        assertBridgeOnly(true, "exact", 1);
        assertBridgeOnly(false, "", 0);
        assertBridgeOnly(false, null, 1);
        assertBridgeOnly(false, "exact", -1);
        assertBridgeOnly(false, "exact", Double.NaN);
        assertBridgeOnly(false, "exact", Double.POSITIVE_INFINITY);
    }

    private void assertBridgeOnly(boolean testMode, String precision, double revenue) {
        when(config.isTestModeEnabled()).thenReturn(testMode);
        when(ad.getRevenuePrecision()).thenReturn(precision);
        when(ad.getRevenue()).thenReturn(revenue);
        try (var objects = mockConstruction(JSObject.class)) {
            List<String> calls = new ArrayList<>();
            MaxAdRevenue.report("banner", ad, config, (name, event) -> {
                calls.add(name);
                verify(event).put("isTestAd", testMode);
            }, (name, event) -> fail("Unexpected GA4 event: " + name));
            assertEquals(List.of("adRevenue"), calls);
        }
    }
}
