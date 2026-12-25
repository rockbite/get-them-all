-- Use the ad attempt's original time and the same retry identity as experiment results.
WITH watches AS (
  SELECT argMax(params,tuple(server_time,params)) AS p
  FROM source.event_proto
  PREWHERE app_id='com.rockbite.getthemout' AND event_name='ad_watch'
    AND time >= fromUnixTimestamp64Milli({start:Int64}) AND time < fromUnixTimestamp64Milli({end:Int64})
    AND time <= fromUnixTimestamp64Milli({checked:Int64})
  WHERE env IN ('prod','production') AND user_id!='' AND positionCaseInsensitive(user_id,'preloaded')=0
    AND server_time <= fromUnixTimestamp64Milli({scanEnd:Int64})
    AND lower(trim(BOTH '"' FROM JSONExtractRaw(params,'is_banner'))) NOT IN ('true','1')
  GROUP BY user_id,time
), attributed AS (
  SELECT coalesce(nullIf(JSONExtractString(p,'placement'),''),JSONExtractString(p,'goal')) AS placement,
    if(lower(trim(BOTH '"' FROM JSONExtractRaw(p,'is_interstitial'))) IN ('true','1')
      OR JSONExtractString(p,'goal')='interstitial','interstitial','rewarded') AS format,
    toFloat64OrNull(trim(BOTH '"' FROM JSONExtractRaw(p,'ad_revenue'))) AS price
  FROM watches
  WHERE match(placement,'^event_[a-z0-9_]{1,64}$')
)
SELECT placement,format,count() AS watches,
  sumIf(ifNull(price,0),isFinite(price) AND price>=0) AS usd,
  countIf(NOT ifNull(isFinite(price) AND price>=0,0)) AS unpriced
FROM attributed GROUP BY placement,format ORDER BY usd DESC,placement,format
SETTINGS max_threads=2,max_execution_time=30,max_memory_usage=268435456,max_bytes_to_read=1073741824,
  output_format_json_quote_64bit_integers=0
FORMAT JSONEachRow
