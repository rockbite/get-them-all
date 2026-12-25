package com.rockbite.mobile.applovinmax;

import android.content.pm.ApplicationInfo;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import androidx.startup.AppInitializer;
import com.applovin.mediation.MaxAd;
import com.applovin.mediation.MaxAdListener;
import com.applovin.mediation.MaxError;
import com.applovin.mediation.MaxReward;
import com.applovin.mediation.MaxRewardedAdListener;
import com.applovin.mediation.ads.MaxInterstitialAd;
import com.applovin.mediation.ads.MaxRewardedAd;
import com.applovin.sdk.AppLovinMediationProvider;
import com.applovin.sdk.AppLovinPrivacySettings;
import com.applovin.sdk.AppLovinSdk;
import com.applovin.sdk.AppLovinSdkInitializationConfiguration;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.analytics.FirebaseAnalytics;
import com.unity3d.services.core.configuration.AdsSdkInitializer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * AppLovin MAX for Get Them Out. JS (src/platform/ads/AdsService.ts) calls initialize only after our own
 * consent flow allowed it, so MAX's built-in terms/privacy flow stays off. Every call runs on the UI
 * thread; one fullscreen ad at a time.
 */
@CapacitorPlugin(name = "RockbiteAppLovinMax")
public class RockbiteAppLovinMaxPlugin extends Plugin {
    private static final String TAG = "RockbiteAppLovinMax";
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, MaxRewardedAd> rewardedAds = new HashMap<>();
    private final Map<String, MaxInterstitialAd> interstitialAds = new HashMap<>();
    private final Map<String, Integer> loadAttempts = new HashMap<>();
    private final List<PluginCall> initializeCalls = new ArrayList<>();
    private boolean initialized;
    private Boolean requestedConsent;
    private PluginCall rewardedCall;
    private String rewardedUnit;
    private JSObject rewardedRecord;
    private boolean rewardEarned;
    private PluginCall interstitialCall;
    private String interstitialUnit;
    private RewardRecoveryStore recovery;
    private BannerController banner;

    @Override
    public void load() {
        recovery = new RewardRecoveryStore(getContext());
        banner = new BannerController(this::notifyListeners, (ad, impression) -> emitRevenue("banner", ad, impression));
    }

    @PluginMethod
    public void initialize(PluginCall call) {
        String sdkKey = call.getString("sdkKey", "").trim();
        if (sdkKey.isEmpty()) { call.reject("sdkKey is required.", "SDK_KEY_MISSING"); return; }
        main.post(() -> {
            if (initialized) { call.resolve(initializeResult()); return; }
            initializeCalls.add(call);
            if (initializeCalls.size() > 1) return;
            AppLovinSdk sdk = AppLovinSdk.getInstance(getContext());
            sdk.getSettings().getTermsAndPrivacyPolicyFlowSettings().setEnabled(false);
            sdk.getSettings().setVerboseLogging(Boolean.TRUE.equals(call.getBoolean("verboseLogging", false)));
            applyConsent(call);
            // The manifest disables Unity's eager AndroidX initializer. Run the same idempotent
            // startup after the privacy gate and flags, before MAX can initialize its adapter.
            AppInitializer.getInstance(getContext()).initializeComponent(AdsSdkInitializer.class);
            AppLovinSdkInitializationConfiguration configuration = AppLovinSdkInitializationConfiguration.builder(sdkKey)
                .setMediationProvider(AppLovinMediationProvider.MAX)
                .setTestDeviceAdvertisingIds(strings(call.getArray("testDeviceIds")))
                .build();
            sdk.initialize(configuration, sdkConfiguration -> main.post(() -> {
                initialized = true;
                JSObject result = initializeResult();
                for (PluginCall pending : initializeCalls) pending.resolve(result);
                initializeCalls.clear();
            }));
        });
    }

    @PluginMethod
    public void setConsent(PluginCall call) {
        main.post(() -> {
            applyConsent(call);
            call.resolve();
        });
    }

    @PluginMethod
    public void getConsentDiagnostics(PluginCall call) {
        if ((getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) {
            call.reject("Consent diagnostics require a debug build.", "DEBUG_ONLY");
            return;
        }
        main.post(() -> {
            JSObject result = new JSObject();
            result.put("initialized", initialized);
            result.put("hasUserConsent", AppLovinPrivacySettings.isUserConsentSet()
                ? AppLovinPrivacySettings.hasUserConsent() : JSObject.NULL);
            result.put("requested", requestedConsent != null ? requestedConsent : JSObject.NULL);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void showMediationDebugger(PluginCall call) {
        if (!requireInitialized(call)) return;
        main.post(() -> { AppLovinSdk.getInstance(getContext()).showMediationDebugger(); call.resolve(); });
    }

    // Rewarded ---------------------------------------------------------------------------------

    @PluginMethod
    public void loadRewarded(PluginCall call) {
        String unit = adUnit(call);
        if (unit == null || !requireInitialized(call)) return;
        main.post(() -> { rewarded(unit).loadAd(); call.resolve(); });
    }

    @PluginMethod
    public void isRewardedReady(PluginCall call) {
        String unit = adUnit(call);
        if (unit == null) return;
        main.post(() -> {
            MaxRewardedAd ad = rewardedAds.get(unit);
            call.resolve(ready(initialized && ad != null && ad.isReady()));
        });
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        String unit = adUnit(call);
        JSObject record = call.getObject("recovery");
        if (unit == null || !requireInitialized(call)) return;
        if (record == null || record.optString("transactionId").isEmpty()) { call.reject("recovery.transactionId is required."); return; }
        main.post(() -> {
            if (recovery.read() != null) { call.reject("An earned reward is waiting to be granted.", "REWARD_RECOVERY_PENDING"); return; }
            if (fullscreenBusy()) { call.reject("A fullscreen ad is already showing.", "FULLSCREEN_AD_BUSY"); return; }
            MaxRewardedAd ad = rewardedAds.get(unit);
            if (ad == null || !ad.isReady()) { call.reject("Rewarded ad is not ready.", "NOT_READY"); return; }
            rewardedCall = call; rewardedUnit = unit; rewardedRecord = record; rewardEarned = false;
            ad.showAd(call.getString("placement", ""), getActivity());
        });
    }

    @PluginMethod
    public void getPendingReward(PluginCall call) {
        JSObject result = new JSObject();
        JSObject reward = recovery.read();
        if (reward != null) result.put("reward", reward);
        call.resolve(result);
    }

    @PluginMethod
    public void acknowledgeReward(PluginCall call) {
        if (!recovery.clear(call.getString("transactionId", ""))) { call.reject("Could not clear the stored reward."); return; }
        call.resolve();
    }

    // Interstitial -----------------------------------------------------------------------------

    @PluginMethod
    public void loadInterstitial(PluginCall call) {
        String unit = adUnit(call);
        if (unit == null || !requireInitialized(call)) return;
        main.post(() -> { interstitial(unit).loadAd(); call.resolve(); });
    }

    @PluginMethod
    public void isInterstitialReady(PluginCall call) {
        String unit = adUnit(call);
        if (unit == null) return;
        main.post(() -> {
            MaxInterstitialAd ad = interstitialAds.get(unit);
            call.resolve(ready(initialized && ad != null && ad.isReady()));
        });
    }

    @PluginMethod
    public void showInterstitial(PluginCall call) {
        String unit = adUnit(call);
        if (unit == null || !requireInitialized(call)) return;
        main.post(() -> {
            if (fullscreenBusy()) { call.reject("A fullscreen ad is already showing.", "FULLSCREEN_AD_BUSY"); return; }
            MaxInterstitialAd ad = interstitialAds.get(unit);
            if (ad == null || !ad.isReady()) { call.reject("Interstitial ad is not ready.", "NOT_READY"); return; }
            interstitialCall = call; interstitialUnit = unit;
            ad.showAd(call.getString("placement", ""), getActivity());
        });
    }

    // Banner -----------------------------------------------------------------------------------

    @PluginMethod
    public void createBanner(PluginCall call) {
        String unit = adUnit(call);
        if (unit == null || !requireInitialized(call)) return;
        main.post(() -> {
            banner.create(getActivity(), unit, call.getString("placement", ""), call.getInt("opportunityNumber"));
            call.resolve();
        });
    }

    @PluginMethod
    public void showBanner(PluginCall call) { main.post(() -> { banner.show(); call.resolve(); }); }

    @PluginMethod
    public void hideBanner(PluginCall call) { main.post(() -> { banner.hide(); call.resolve(); }); }

    @PluginMethod
    public void destroyBanner(PluginCall call) { main.post(() -> { banner.destroy(); call.resolve(); }); }

    @Override
    protected void handleOnDestroy() {
        banner.destroy();
        super.handleOnDestroy();
    }

    // Internals --------------------------------------------------------------------------------

    private MaxRewardedAd rewarded(String unit) {
        MaxRewardedAd ad = rewardedAds.get(unit);
        if (ad != null) return ad;
        ad = MaxRewardedAd.getInstance(unit);
        ad.setListener(new RewardedListener());
        ad.setRevenueListener(revenue -> emitRevenue("rewarded", revenue));
        rewardedAds.put(unit, ad);
        return ad;
    }

    private MaxInterstitialAd interstitial(String unit) {
        MaxInterstitialAd ad = interstitialAds.get(unit);
        if (ad != null) return ad;
        ad = new MaxInterstitialAd(unit);
        ad.setListener(new InterstitialListener());
        ad.setRevenueListener(revenue -> emitRevenue("interstitial", revenue));
        interstitialAds.put(unit, ad);
        return ad;
    }

    /** AppLovin's recommended back-off: retry a failed load after 2^n seconds, at most 64. */
    private void retryLoad(String unit, Runnable load) {
        int attempt = Math.min(6, loadAttempts.getOrDefault(unit, 0) + 1);
        loadAttempts.put(unit, attempt);
        main.postDelayed(load, (1L << attempt) * 1000L);
    }

    private void applyConsent(PluginCall call) {
        Boolean consent = call.getBoolean("hasUserConsent");
        if (consent != null) {
            requestedConsent = consent;
            AppLovinPrivacySettings.setHasUserConsent(consent);
        }
        MetaPrivacy.apply(consent);
    }

    private boolean fullscreenBusy() { return rewardedCall != null || interstitialCall != null; }

    private boolean requireInitialized(PluginCall call) {
        if (initialized) return true;
        call.reject("AppLovin MAX is not initialized.", "NOT_INITIALIZED");
        return false;
    }

    private static String adUnit(PluginCall call) {
        String unit = call.getString("adUnitId", "").trim();
        if (!unit.isEmpty()) return unit;
        call.reject("adUnitId is required.", "AD_UNIT_MISSING");
        return null;
    }

    private JSObject initializeResult() {
        var config = AppLovinSdk.getInstance(getContext()).getConfiguration();
        JSObject result = new JSObject();
        result.put("countryCode", config.getCountryCode());
        result.put("testMode", config.isTestModeEnabled());
        return result;
    }

    private static JSObject ready(boolean value) {
        JSObject result = new JSObject();
        result.put("ready", value);
        return result;
    }

    static JSObject adInfo(MaxAd ad) {
        JSObject info = new JSObject();
        info.put("adUnitId", ad.getAdUnitId());
        info.put("networkName", ad.getNetworkName());
        info.put("placement", ad.getPlacement());
        info.put("revenue", ad.getRevenue());
        return info;
    }

    private void emitRevenue(String format, MaxAd ad) {
        emitRevenue(format, ad, null);
    }

    private void emitRevenue(String format, MaxAd ad, JSObject impression) {
        MaxAdRevenue.report(format, ad, AppLovinSdk.getInstance(getContext()).getConfiguration(),
            (name, event) -> {
                if (impression != null) event.put("banner", impression);
                notifyListeners(name, event);
            }, (name, event) -> FirebaseAnalytics.getInstance(getContext()).logEvent(name, event));
    }

    private void fullscreen(boolean active, String format) {
        JSObject event = new JSObject();
        event.put("active", active);
        event.put("format", format);
        if (active && format.equals("rewarded") && rewardedRecord != null)
            event.put("transactionId", rewardedRecord.optString("transactionId"));
        if (active && format.equals("interstitial") && interstitialCall != null)
            event.put("transactionId", interstitialCall.getString("transactionId"));
        notifyListeners("fullscreenAd", event);
    }

    private static List<String> strings(JSArray array) {
        List<String> values = new ArrayList<>();
        if (array == null) return values;
        for (int i = 0; i < array.length(); i++) values.add(array.optString(i));
        return values;
    }

    private void finishRewarded(MaxAd ad, String error) {
        PluginCall call = rewardedCall;
        String unit = rewardedUnit;
        rewardedCall = null; rewardedUnit = null; rewardedRecord = null;
        if (call != null) {
            fullscreen(false, "rewarded");
            if (error != null) call.reject(error, "SHOW_FAILED");
            else {
                JSObject result = new JSObject();
                result.put("rewarded", rewardEarned);
                result.put("ad", adInfo(ad));
                call.resolve(result);
            }
        }
        if (unit != null) rewarded(unit).loadAd();
    }

    private void finishInterstitial(MaxAd ad, String error) {
        PluginCall call = interstitialCall;
        String unit = interstitialUnit;
        interstitialCall = null; interstitialUnit = null;
        if (call != null) {
            fullscreen(false, "interstitial");
            if (error != null) call.reject(error, "SHOW_FAILED");
            else {
                JSObject result = new JSObject();
                result.put("shown", true);
                result.put("ad", adInfo(ad));
                call.resolve(result);
            }
        }
        if (unit != null) interstitial(unit).loadAd();
    }

    private class RewardedListener implements MaxRewardedAdListener {
        @Override public void onAdLoaded(MaxAd ad) { loadAttempts.remove(ad.getAdUnitId()); }
        @Override public void onAdLoadFailed(String unit, MaxError error) { retryLoad(unit, () -> rewarded(unit).loadAd()); }
        @Override public void onAdDisplayed(MaxAd ad) {
            if (rewardedCall != null && ad.getAdUnitId().equals(rewardedUnit)) fullscreen(true, "rewarded");
        }
        @Override public void onAdClicked(MaxAd ad) {}
        @Override public void onAdHidden(MaxAd ad) { if (ad.getAdUnitId().equals(rewardedUnit)) finishRewarded(ad, null); }
        @Override public void onAdDisplayFailed(MaxAd ad, MaxError error) {
            if (ad.getAdUnitId().equals(rewardedUnit)) finishRewarded(ad, error.getMessage());
        }
        @Override public void onUserRewarded(MaxAd ad, MaxReward reward) {
            if (!ad.getAdUnitId().equals(rewardedUnit) || rewardedRecord == null) return;
            rewardEarned = true;
            // Persist before JS hears anything: the WebView may die before the grant is saved.
            if (!recovery.write(rewardedRecord)) Log.w(TAG, "Earned reward could not be stored for crash recovery.");
            notifyListeners("rewarded", rewardedRecord);
        }
    }

    private class InterstitialListener implements MaxAdListener {
        @Override public void onAdLoaded(MaxAd ad) { loadAttempts.remove(ad.getAdUnitId()); }
        @Override public void onAdLoadFailed(String unit, MaxError error) { retryLoad(unit, () -> interstitial(unit).loadAd()); }
        @Override public void onAdDisplayed(MaxAd ad) {
            if (interstitialCall != null && ad.getAdUnitId().equals(interstitialUnit)) fullscreen(true, "interstitial");
        }
        @Override public void onAdClicked(MaxAd ad) {}
        @Override public void onAdHidden(MaxAd ad) { if (ad.getAdUnitId().equals(interstitialUnit)) finishInterstitial(ad, null); }
        @Override public void onAdDisplayFailed(MaxAd ad, MaxError error) {
            if (ad.getAdUnitId().equals(interstitialUnit)) finishInterstitial(ad, error.getMessage());
        }
    }
}
