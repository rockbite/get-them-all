package com.rockbite.mobile.applovinmax;

import com.applovin.mediation.MaxAd;
import com.applovin.mediation.MaxAdWaterfallInfo;
import com.getcapacitor.JSObject;
import java.util.UUID;
import java.util.WeakHashMap;

/** Correlates MAX callbacks for one fill, including wrappers around the same waterfall winner. */
final class BannerImpressions {
    private final WeakHashMap<Object, JSObject> records = new WeakHashMap<>();

    JSObject data(MaxAd ad, Integer opportunityNumber) {
        MaxAdWaterfallInfo waterfall = ad.getWaterfall();
        MaxAd winner = waterfall == null ? null : waterfall.getLoadedAd();
        JSObject record = records.get(ad);
        if (record == null && winner != null) record = records.get(winner);
        if (record == null && waterfall != null) record = records.get(waterfall);
        if (record == null) {
            record = new JSObject();
            record.put("id", UUID.randomUUID().toString());
            record.put("placement", ad.getPlacement());
            if (opportunityNumber != null) record.put("opportunityNumber", opportunityNumber.intValue());
        }
        records.put(ad, record);
        if (winner != null) records.put(winner, record);
        if (waterfall != null) records.put(waterfall, record);
        return record;
    }
}
