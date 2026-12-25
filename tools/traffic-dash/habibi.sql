-- Launch cohort from production premium_starter_pack config history (UTC).
WITH
    toDateTime64('2026-12-03 13:45:34.970', 3, 'UTC') AS enabled_at,
    now64(3, 'UTC') AS sampled,
    receipts AS (
        SELECT coalesce(nullIf(JSONExtractString(params, 'transaction_id'), ''),
                        nullIf(JSONExtractString(params, 'order_id'), '')) AS receipt,
               max(lower(trim(BOTH '"' FROM JSONExtractRaw(params, 'is_refunded'))) IN ('true', '1')) AS refunded
        FROM source.event_proto
        PREWHERE app_id = 'com.rockbite.getthemout' AND event_name = 'purchase'
          AND time BETWEEN enabled_at AND sampled
        WHERE env IN ('prod', 'production') AND user_id != '' AND positionCaseInsensitive(user_id, 'preloaded') = 0
          AND JSONExtractString(params, 'sku') = 'com.rockbite.getthemout.nasser_starter_pack'
          AND lower(trim(BOTH '"' FROM JSONExtractRaw(params, 'test'))) IN ('false', '0')
        GROUP BY receipt HAVING receipt IS NOT NULL
    ),
    -- CampaignInventory.canIntroduceStarterPack limits introduction to these two levels.
    -- Gameplay telemetry cannot verify price availability, save eligibility or an impression.
    milestone AS (
        SELECT user_id, JSONExtractInt(params, 'level') AS level,
               arrayMap(v -> toUInt32OrZero(v), splitByChar('.', trimBoth(client_version))) AS version
        FROM source.event_proto
        PREWHERE app_id = 'com.rockbite.getthemout' AND time BETWEEN enabled_at AND sampled
          AND event_name IN ('session_start', 'upgrade', 'level', 'level_start', 'level_complete', 'active_time_reached', 'quest', 'session_end')
        WHERE env IN ('prod', 'production') AND user_id != '' AND positionCaseInsensitive(user_id, 'preloaded') = 0
          AND lower(platform) IN ('android', 'ios') AND upper(trimBoth(geo)) IN ('SA','AE','QA','KW','BH','OM')
          AND match(trimBoth(client_version), '^[0-9]+[.][0-9]+[.][0-9]+$') AND version >= [0, 1, 15]
          AND (level = 4 OR (level = 3 AND JSONExtractInt(params, 'stations_open') >= 3))
    )
SELECT toUnixTimestamp64Milli(sampled) AS sampledAt,
       (SELECT countIf(refunded = 0) FROM receipts) AS sold,
       (SELECT uniqExact(user_id) FROM milestone) AS potentialPlayers
SETTINGS max_threads = 2, max_execution_time = 8, output_format_json_quote_64bit_integers = 0
FORMAT JSONEachRow
