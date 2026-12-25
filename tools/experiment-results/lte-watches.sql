-- A retry keeps the original watch time, even if it lands in a different table.
-- Keep the winning row intact, including a missing revenue value.
WITH attempts AS (
    SELECT user_id, time, server_time, params, simpleJSONExtractString(params,'goal') AS ad_goal,
        toFloat64OrNull(trim(BOTH '"' FROM simpleJSONExtractRaw(params,'ad_revenue'))) AS price,
        0 AS typed
    FROM source.event_proto
    PREWHERE event_name='ad_watch' AND $window
    UNION ALL
    SELECT user_id, time, server_time, params, goal,
        if(simpleJSONHas(params,'failed:ad_revenue'), NULL, toFloat64(ad_revenue)), 1
    FROM source.ad_watch
    PREWHERE $window
), watches AS (
    SELECT user_id, time, argMax(tuple(params,ad_goal,price), tuple(server_time,typed,params)) AS winner
    FROM attempts
    WHERE ad_goal!='banner'
      AND lower(trim(BOTH '"' FROM simpleJSONExtractRaw(params,'is_banner'))) NOT IN ('true','1')
    GROUP BY user_id,time
)
SELECT hex(SHA256(user_id)) AS uid, toUnixTimestamp64Milli(time) AS ms,
    coalesce(nullIf(simpleJSONExtractString(winner.1,'placement'),''),winner.2) AS item, winner.3 AS usd
FROM watches
WHERE match(item,'^event_[a-z0-9_]{1,64}$')
    AND lower(trim(BOTH '"' FROM simpleJSONExtractRaw(winner.1,'is_interstitial'))) NOT IN ('true','1')
    AND winner.2!='interstitial'
