WITH
    now64(3, 'UTC') AS sampled,
    toUnixTimestamp64Milli(sampled) AS sampled_ms,
    production AS (
        SELECT user_id, time, event_name, server_time, params, geo, trimBoth(client_version) AS reported_version
        FROM source.event_proto
        PREWHERE app_id = 'com.rockbite.getthemout'
          AND time BETWEEN sampled - INTERVAL 34 MINUTE AND sampled
        WHERE env IN ('prod', 'production') AND user_id != ''
          AND positionCaseInsensitive(user_id, 'preloaded') = 0
    ),
    -- Sample the trailing five minutes at each of 30 one-minute intervals.
    players AS (
        SELECT user_id, groupUniqArray(greatest(0, intDiv(sampled_ms - toUnixTimestamp64Milli(time) - 1, 60000))) AS ages,
            argMaxIf(upper(trimBoth(geo)), tuple(time, server_time, geo),
                time >= sampled - INTERVAL 5 MINUTE AND trimBoth(geo) != '') AS country,
            argMaxIf(reported_version, tuple(time, server_time, reported_version),
                time >= sampled - INTERVAL 5 MINUTE AND reported_version != '') AS version
        FROM production GROUP BY user_id
    ),
    traffic AS (
        SELECT sumForEach(arrayMap(i -> hasAny(ages, range(i, i + 5)), range(30))) AS counts,
            sumMapIf([country], [toUInt64(1)], hasAny(ages, range(5))) AS country_counts,
            sumMapIf([version], [toUInt64(1)], hasAny(ages, range(5))) AS version_counts
        FROM players
    ),
    ads AS (
        SELECT user_id, time, argMax(params, server_time) AS p,
            lower(trim(BOTH '"' FROM JSONExtractRaw(p, 'is_interstitial'))) IN ('true','1')
              OR JSONExtractString(p, 'goal') = 'interstitial' AS inter,
            toFloat64OrNull(trim(BOTH '"' FROM JSONExtractRaw(p, 'ad_revenue'))) AS ad_usd
        FROM production
        WHERE time >= sampled - INTERVAL 15 MINUTE AND event_name = 'ad_watch'
          AND lower(trim(BOTH '"' FROM JSONExtractRaw(params, 'is_banner'))) NOT IN ('true','1')
        GROUP BY user_id, time
    ),
    purchase_receipts AS (
        SELECT user_id, time, argMax(params, server_time) AS p,
            coalesce(nullIf(JSONExtractString(p, 'transaction_id'), ''), nullIf(JSONExtractString(p, 'order_id'), ''), toString(time)) AS txn,
            coalesce(toInt64OrNull(trim(BOTH '"' FROM JSONExtractRaw(p, 'purchase_time'))), toUnixTimestamp64Milli(time)) AS bought_ms,
            toFloat64OrNull(trim(BOTH '"' FROM JSONExtractRaw(p, 'value_usd'))) AS iap_usd,
            lower(trim(BOTH '"' FROM JSONExtractRaw(p, 'is_refunded'))) IN ('true','1') AS refunded
        FROM source.event_proto
        PREWHERE app_id = 'com.rockbite.getthemout' AND event_name = 'purchase'
          AND time BETWEEN sampled - INTERVAL 1 DAY AND sampled
        WHERE env IN ('prod', 'production') AND user_id != '' AND positionCaseInsensitive(user_id, 'preloaded') = 0
        GROUP BY user_id, time
        HAVING lower(trim(BOTH '"' FROM JSONExtractRaw(p, 'test'))) IN ('false','0')
    ),
    purchases AS (
        SELECT user_id, txn, max(iap_usd) AS price, min(bought_ms) AS bought,
            argMax(JSONExtractString(p, 'sku'), time) AS sku
        FROM purchase_receipts GROUP BY user_id, txn
        HAVING max(refunded) = 0 AND bought BETWEEN sampled_ms - 86400000 AND sampled_ms
    )
SELECT sampled_ms AS sampledAt,
    if(empty(counts), arrayMap(i -> toUInt64(0), range(30)), arrayReverse(counts)) AS players,
    mapFromArrays(country_counts.1, country_counts.2) AS countries,
    mapFromArrays(version_counts.1, version_counts.2) AS versions,
    (SELECT sumIf(ifNull(ad_usd, 0), NOT inter) FROM ads) AS rewarded,
    (SELECT sumIf(ifNull(ad_usd, 0), inter) FROM ads) AS interstitial,
    (SELECT sumIf(ifNull(price, 0), bought >= sampled_ms - 900000) FROM purchases) AS purchases,
    (SELECT groupArray(tuple(sku, price, bought)) FROM (SELECT sku, price, bought FROM purchases ORDER BY bought DESC, txn LIMIT 3)) AS recentPurchases,
    (SELECT countIf(isNull(ad_usd)) FROM ads)
      + (SELECT countIf(isNull(price) AND bought >= sampled_ms - 900000) FROM purchases) AS unpriced
FROM traffic
SETTINGS max_threads = 2, max_execution_time = 8, output_format_json_quote_64bit_integers = 0
FORMAT JSONEachRow
