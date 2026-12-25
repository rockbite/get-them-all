-- A run can span the migration. Reduce both feeds together before choosing
-- the earliest eligible build. Session starts and watches now ship separately.
SELECT hex(SHA256(user_id)) AS uid, client_version AS version,
    toUnixTimestamp64Milli(min(time)) AS first,
    toUnixTimestamp64Milli(minOrNullIf(time, campaign_level >= 4)) AS eligible,
    upper(trimBoth(argMinIf(country, time, country != ''))) AS geo
FROM (
    SELECT user_id, client_version, time, geo AS country, simpleJSONExtractInt(params,'level') AS campaign_level
    FROM source.event_proto
    PREWHERE $window AND event_name!='purchase' AND session_number>0 AND session_id!=''
    UNION ALL
    SELECT user_id, client_version, time, geo, level
    FROM source.et_events
    PREWHERE $window AND event_name!='purchase' AND session_number>0 AND session_id!=''
    UNION ALL
    SELECT user_id, client_version, time, geo, level
    FROM source.int_session_start
    PREWHERE $window AND n_session>0 AND simpleJSONExtractString(params,'session_id')!=''
    UNION ALL
    SELECT user_id, client_version, time, geo, level
    FROM source.ad_watch
    PREWHERE $window AND n_session>0 AND simpleJSONExtractString(params,'session_id')!=''
)
GROUP BY user_id,client_version
