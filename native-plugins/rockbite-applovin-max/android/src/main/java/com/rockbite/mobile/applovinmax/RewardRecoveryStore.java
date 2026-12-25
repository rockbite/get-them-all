package com.rockbite.mobile.applovinmax;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import com.getcapacitor.JSObject;
import org.json.JSONException;

/**
 * One earned-but-not-yet-granted reward ({transactionId, placement, payload}), written synchronously
 * when MAX reports the reward and cleared when JS acknowledges the grant.
 */
final class RewardRecoveryStore {
    private static final String PREFERENCES = "com.rockbite.mobile.ads.rewardRecovery";
    private static final String KEY = "earnedReward";
    private final SharedPreferences preferences;

    RewardRecoveryStore(Context context) {
        preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    JSObject read() {
        String saved = preferences.getString(KEY, null);
        if (saved == null) return null;
        try {
            return new JSObject(saved);
        } catch (JSONException error) {
            // Unreadable records can never be granted; drop them so rewarded ads are not blocked forever.
            Log.e("RockbiteAppLovinMax", "Dropping an unreadable stored reward.", error);
            preferences.edit().remove(KEY).commit();
            return null;
        }
    }

    boolean write(JSObject record) {
        return preferences.edit().putString(KEY, record.toString()).commit();
    }

    /** Clears only the matching record; acknowledging an unknown id is a no-op. */
    boolean clear(String transactionId) {
        JSObject saved = read();
        if (saved == null || !saved.optString("transactionId").equals(transactionId)) return true;
        return preferences.edit().remove(KEY).commit();
    }
}
