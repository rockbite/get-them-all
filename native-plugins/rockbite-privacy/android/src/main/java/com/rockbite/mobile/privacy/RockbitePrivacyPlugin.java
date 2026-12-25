package com.rockbite.mobile.privacy;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.analytics.FirebaseAnalytics;
import com.usercentrics.sdk.BannerSettings;
import com.usercentrics.sdk.Usercentrics;
import com.usercentrics.sdk.UsercentricsBanner;
import com.usercentrics.sdk.UsercentricsConsentUserResponse;
import com.usercentrics.sdk.UsercentricsOptions;
import com.usercentrics.sdk.UsercentricsReadyStatus;
import com.usercentrics.sdk.UsercentricsServiceConsent;
import com.usercentrics.sdk.UsercentricsUserInteraction;
import com.usercentrics.sdk.models.common.UsercentricsLoggerLevel;
import java.util.EnumMap;
import java.util.List;
import kotlin.Unit;
import kotlin.jvm.functions.Function1;

@CapacitorPlugin(name = "RockbitePrivacy")
public class RockbitePrivacyPlugin extends Plugin {
    private boolean ready, exempt, required, denied;
    private Boolean collectionRequested;
    private boolean firebaseDenialRequested;
    private List<UsercentricsServiceConsent> services = java.util.Collections.emptyList();
    private UsercentricsBanner banner;

    @PluginMethod
    public void requestConsentInfo(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (ready) { call.resolve(state()); return; }
            UsercentricsOptions options = new UsercentricsOptions();
            String testSettings = call.getString("settingsId");
            boolean testLaunch = testSettings != null && !testSettings.isEmpty()
                && (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
            if (testLaunch) options.setSettingsId(testSettings);
            else options.setRuleSetId(call.getString("rulesetId", ""));
            options.setDefaultLanguage("en");
            options.setVersion("latest");
            options.setTimeoutMillis(10000L);
            options.setInitTimeoutMillis(10000L);
            options.setConsentMediation(true);
            if (call.getBoolean("debug", false)) options.setLoggerLevel(UsercentricsLoggerLevel.DEBUG);
            Usercentrics.initialize(getContext().getApplicationContext(), options);
            Usercentrics.isReady(status -> {
                getActivity().runOnUiThread(() -> acceptStatus(call, status, testLaunch));
                return Unit.INSTANCE;
            }, error -> {
                call.reject(error.getMessage(), offline() ? "OFFLINE" : "CONSENT_INIT_FAILED");
                return Unit.INSTANCE;
            });
        });
    }

    private boolean offline() {
        ConnectivityManager manager = getContext().getSystemService(ConnectivityManager.class);
        NetworkCapabilities caps = manager.getNetworkCapabilities(manager.getActiveNetwork());
        return caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    private void acceptStatus(PluginCall call, UsercentricsReadyStatus status, boolean testLaunch) {
        ready = true;
        exempt = status.getGeolocationRuleset() != null && !status.getGeolocationRuleset().getBannerRequiredAtLocation();
        required = !exempt && (testLaunch || status.getShouldCollectConsent());
        services = status.getConsents();
        denied = false;
        call.resolve(state());
    }

    @PluginMethod public void showConsentFormIfRequired(PluginCall call) { present(call, true); }
    @PluginMethod public void showPrivacyOptions(PluginCall call) { present(call, false); }

    private void present(PluginCall call, boolean first) {
        getActivity().runOnUiThread(() -> {
            if (!ready || banner != null) { call.reject("Consent UI unavailable"); return; }
            if (first && !required) { call.resolve(state()); return; }
            banner = new UsercentricsBanner(getActivity(), new BannerSettings());
            Function1<UsercentricsConsentUserResponse, Unit> completion = response -> {
                banner = null;
                if (response == null || response.getUserInteraction() == UsercentricsUserInteraction.NO_INTERACTION) {
                    call.reject("Consent dialog dismissed.", "CONSENT_DISMISSED");
                    return Unit.INSTANCE;
                } else {
                    denied = response.getUserInteraction() == UsercentricsUserInteraction.DENY_ALL;
                    services = response.getConsents();
                    required = false;
                }
                call.resolve(state());
                return Unit.INSTANCE;
            };
            if (first) banner.showFirstLayer(completion);
            else banner.showSecondLayer(completion);
        });
    }

    private Boolean service(String template) {
        for (UsercentricsServiceConsent item : services)
            if (template.equals(item.getTemplateId())) return item.getStatus();
        return null;
    }

    private JSObject state() {
        SharedPreferences tcf = getContext().getSharedPreferences(getContext().getPackageName() + "_preferences", Context.MODE_PRIVATE);
        String purposes = tcf.getString("IABTCF_PurposeConsents", "");
        boolean resolved = ready && !required;
        JSObject result = new JSObject();
        result.put("canRequestAds", resolved);
        result.put("personalizedAdsAllowed", resolved && !denied && ConsentDecision.personalized(
            exempt, service("fHczTMzX8"), service("GqhZxB-iiydzEk"), purposes));
        result.put("privacyOptionsRequired", ready && !exempt);
        result.put("consentStatus", !ready ? "unknown" : required ? "required" : exempt ? "not-required" : "obtained");
        result.put("gdprApplies", tcf.contains("IABTCF_gdprApplies") ? tcf.getInt("IABTCF_gdprApplies", 0) == 1 : JSObject.NULL);
        result.put("purposeConsents", purposes);
        result.put("tracking", "unavailable");
        return result;
    }

    private static Object nullable(Object value) { return value == null ? JSObject.NULL : value; }

    @PluginMethod public void getConsentDiagnostics(PluginCall call) {
        if ((getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) {
            call.reject("Consent diagnostics require a debug build.", "DEBUG_ONLY");
            return;
        }
        getActivity().runOnUiThread(() -> {
            SharedPreferences tcf = getContext().getSharedPreferences(getContext().getPackageName() + "_preferences", Context.MODE_PRIVATE);
            JSObject current = state();
            JSObject result = new JSObject();
            result.put("ready", ready);
            result.put("status", current.optString("consentStatus"));
            result.put("settingsId", ready ? Usercentrics.getInstance().getCMPData().getSettings().getSettingsId() : JSObject.NULL);
            result.put("analyticsService", nullable(service("diWdt4yLB")));
            result.put("advertisingService", nullable(service("GqhZxB-iiydzEk")));
            result.put("appLovinService", nullable(service("fHczTMzX8")));
            result.put("gdprApplies", nullable(current.opt("gdprApplies")));
            result.put("tcfPresent", !tcf.getString("IABTCF_TCString", "").isEmpty());
            String bits = current.optString("purposeConsents");
            result.put("purposes", bits.matches("[01]{4,}") ? bits.substring(0, 4) : "");
            result.put("tracking", "unavailable");
            result.put("collectionRequested", nullable(collectionRequested));
            result.put("firebaseDenialRequested", firebaseDenialRequested);
            call.resolve(result);
        });
    }

    @PluginMethod public void getConsentState(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(state()));
    }

    @PluginMethod public void requestTracking(PluginCall call) {
        JSObject result = new JSObject();
        result.put("tracking", "unavailable");
        call.resolve(result);
    }

    @PluginMethod public void applyResolvedConsent(PluginCall call) { apply(call, false); }
    @PluginMethod public void applyTemporaryDenial(PluginCall call) { apply(call, true); }

    private void apply(PluginCall call, boolean temporary) {
        getActivity().runOnUiThread(() -> {
            if (!temporary && (!ready || required)) { call.reject("Consent not resolved"); return; }
            FirebaseApp.initializeApp(getContext());
            FirebaseAnalytics analytics = FirebaseAnalytics.getInstance(getContext());
            if (temporary) {
                // Do not record an offline fallback as a response in Usercentrics or IAB storage.
                EnumMap<FirebaseAnalytics.ConsentType, FirebaseAnalytics.ConsentStatus> flags =
                    new EnumMap<>(FirebaseAnalytics.ConsentType.class);
                for (FirebaseAnalytics.ConsentType type : FirebaseAnalytics.ConsentType.values())
                    flags.put(type, FirebaseAnalytics.ConsentStatus.DENIED);
                analytics.setConsent(flags);
            }
            // Usercentrics mediates the four purpose signals. Collection is a separate basic-mode switch.
            Boolean choice = service("diWdt4yLB");
            collectionRequested = !temporary && !denied && (choice != null ? choice : exempt);
            firebaseDenialRequested = temporary;
            analytics.setAnalyticsCollectionEnabled(collectionRequested);
            call.resolve();
        });
    }

    @PluginMethod public void resetConsent(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!ready) { call.reject("Usercentrics unavailable"); return; }
            Usercentrics.getInstance().clearUserSession(status -> {
                getActivity().runOnUiThread(() -> acceptStatus(call, status, false));
                return Unit.INSTANCE;
            }, error -> {
                call.reject(error.getMessage());
                return Unit.INSTANCE;
            });
        });
    }
}
