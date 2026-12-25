package com.rockbite.mobile.applovinmax;

import android.app.Activity;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.applovin.mediation.MaxAd;
import com.applovin.mediation.MaxAdFormat;
import com.applovin.mediation.MaxAdViewAdListener;
import com.applovin.mediation.MaxError;
import com.applovin.mediation.ads.MaxAdView;
import com.applovin.sdk.AppLovinSdkUtils;
import com.getcapacitor.JSObject;

/**
 * One bottom banner over the WebView, lifted above the system-bar / cutout inset. It is visible only
 * while JS wants it and an ad has loaded, and reports the covered height (CSS px = dp) as
 * "bannerState" so the game UI can inset.
 */
final class BannerController implements MaxAdViewAdListener {
    interface Events { void emit(String event, JSObject data); }
    interface Revenue { void paid(MaxAd ad, JSObject impression); }

    private final Events events;
    private final Revenue revenue;
    private Activity activity;
    private MaxAdView view;
    private int retrySeconds = 2;
    private boolean wanted;
    private boolean loaded;
    private Integer opportunityNumber;
    private JSObject pendingPresentation;
    private final BannerImpressions impressions = new BannerImpressions();
    private float reportedHeight = -1;

    BannerController(Events events, Revenue revenue) {
        this.events = events;
        this.revenue = revenue;
    }

    void create(Activity activity, String adUnitId, String placement, Integer opportunityNumber) {
        destroy();
        this.activity = activity;
        this.opportunityNumber = opportunityNumber;
        boolean tablet = AppLovinSdkUtils.isTablet(activity);
        view = new MaxAdView(adUnitId, tablet ? MaxAdFormat.LEADER : MaxAdFormat.BANNER);
        view.setListener(this);
        view.setRevenueListener(ad -> revenue.paid(ad, impressions.data(ad, opportunityNumber)));
        view.setPlacement(placement);
        view.setExtraParameter("adaptive_banner", "false");
        view.setExtraParameter("allow_pause_auto_refresh_immediately", "true");
        view.setBackgroundColor(Color.BLACK);
        view.setVisibility(View.GONE);
        ViewCompat.setOnApplyWindowInsetsListener(view, (banner, insets) -> {
            FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) banner.getLayoutParams();
            int bottom = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()).bottom;
            if (params.bottomMargin != bottom) {
                params.bottomMargin = bottom;
                banner.setLayoutParams(params);
            }
            return insets;
        });
        view.addOnLayoutChangeListener((banner, l, t, r, b, ol, ot, oright, ob) -> reportBounds());
        content().addView(view, layout());
        view.stopAutoRefresh();
        view.loadAd();
    }

    void show() { wanted = true; update(); }

    void hide() { wanted = false; update(); }

    void destroy() {
        wanted = false;
        loaded = false;
        pendingPresentation = null;
        retrySeconds = 2;
        if (view != null) {
            view.removeCallbacks(retryLoad);
            view.setListener(null);
            view.setRevenueListener(null);
            content().removeView(view);
            view.destroy();
            view = null;
        }
        report(false, 0);
    }

    private void update() {
        if (view == null) { report(false, 0); return; }
        boolean visible = wanted && loaded;
        if (visible) {
            view.setLayoutParams(layout());
            view.setVisibility(View.VISIBLE);
            if (pendingPresentation != null) {
                events.emit("bannerPresented", pendingPresentation);
                pendingPresentation = null;
            }
            view.startAutoRefresh();
            reportBounds();
        } else {
            view.setVisibility(View.GONE);
            view.stopAutoRefresh();
            report(false, 0);
        }
    }

    private void reportBounds() {
        if (wanted && loaded && view != null && view.isLaidOut()) {
            float density = activity.getResources().getDisplayMetrics().density;
            report(true, (content().getHeight() - view.getTop()) / density);
        }
    }

    private FrameLayout.LayoutParams layout() {
        int height = AppLovinSdkUtils.dpToPx(activity, AppLovinSdkUtils.isTablet(activity) ? 90 : 50);
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, height, Gravity.BOTTOM);
        params.bottomMargin = bottomInset();
        return params;
    }

    private int bottomInset() {
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(content());
        if (insets == null) return 0;
        Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
        return bars.bottom;
    }

    private ViewGroup content() { return activity.findViewById(android.R.id.content); }

    private void report(boolean visible, float height) {
        if (height == reportedHeight) return;
        reportedHeight = height;
        JSObject event = new JSObject();
        event.put("visible", visible);
        event.put("height", height);
        events.emit("bannerState", event);
    }

    // Until first fill the view is hidden and MAX auto-refresh is paused.
    private final Runnable retryLoad = () -> { if (view != null && wanted && !loaded) view.loadAd(); };

    @Override public void onAdLoaded(MaxAd ad) {
        if (view == null) return;
        view.removeCallbacks(retryLoad);
        retrySeconds = 2;
        loaded = true;
        pendingPresentation = impressions.data(ad, opportunityNumber);
        update();
    }

    private void retryFirstFill() {
        if (view == null || loaded) return;
        view.removeCallbacks(retryLoad);
        view.postDelayed(retryLoad, retrySeconds * 1000L);
        retrySeconds = Math.min(64, retrySeconds * 2);
    }
    @Override public void onAdLoadFailed(String adUnitId, MaxError error) { retryFirstFill(); }
    @Override public void onAdDisplayed(MaxAd ad) {}
    @Override public void onAdHidden(MaxAd ad) {}
    @Override public void onAdClicked(MaxAd ad) {}
    @Override public void onAdDisplayFailed(MaxAd ad, MaxError error) {
        loaded = false;
        update();
        retryFirstFill();
    }
    @Override public void onAdExpanded(MaxAd ad) {}
    @Override public void onAdCollapsed(MaxAd ad) {}
}
