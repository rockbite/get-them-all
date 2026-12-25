package com.rockbite.mobile.storereview;

import android.app.Activity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;

/**
 * Google Play In-App Review for Get Them Out. src/platform/store-review/StoreReviewService.ts decides
 * whether to ask; Play applies its own quota on top and never says whether the card was shown.
 * The card only appears for builds installed from Play (internal app sharing, a test track or
 * production); see docs/platform/store-review.md.
 */
@CapacitorPlugin(name = "RockbiteStoreReview")
public class RockbiteStoreReviewPlugin extends Plugin {

    /** Resolves when the review flow has finished (shown, dismissed or skipped by Play's quota). */
    @PluginMethod
    public void requestReview(PluginCall call) {
        ReviewManager manager = ReviewManagerFactory.create(getContext());
        manager.requestReviewFlow().addOnCompleteListener(request -> {
            if (!request.isSuccessful()) {
                Exception error = request.getException();
                call.reject("Play In-App Review is unavailable: " + (error == null ? "unknown error" : error.getMessage()), "REVIEW_UNAVAILABLE", error);
                return;
            }
            Activity activity = getActivity();
            if (activity == null || activity.isFinishing()) {
                call.reject("No foreground activity for the review flow.", "NO_ACTIVITY");
                return;
            }
            // The flow's result carries no outcome on purpose; completion is all Play reports.
            manager.launchReviewFlow(activity, request.getResult()).addOnCompleteListener(flow -> call.resolve());
        });
    }
}
