-- One immutable event-time hour, shared across experiments and enrollment pages.
-- Leave one hour for delivery. Later retries cannot change a published statistical look.
SELECT user_id AS uid, event_name AS kind, toUnixTimestamp64Milli(time) AS ms,
  toUnixTimestamp64Milli(meta.1) AS opened, meta.2 AS session_no,
  JSONExtractInt(p,'level') AS level,
  lower(trim(BOTH '"' FROM JSONExtractRaw(p,'is_interstitial'))) IN ('true','1')
    OR JSONExtractString(p,'goal')='interstitial' AS inter,
  toFloat64OrNull(trim(BOTH '"' FROM JSONExtractRaw(p,if(kind='purchase','value_usd','ad_revenue')))) AS usd,
  coalesce(nullIf(JSONExtractString(p,'transaction_id'),''),nullIf(JSONExtractString(p,'order_id'),'')) AS txn,
  lower(trim(BOTH '"' FROM JSONExtractRaw(p,'is_refunded'))) IN ('true','1') AS refunded,
  toInt64OrNull(trim(BOTH '"' FROM JSONExtractRaw(p,'purchase_time'))) AS bought
FROM (
  SELECT user_id,event_name,time,argMax(params,tuple(server_time,params)) AS p,
    argMax(tuple(first_open,session_number),tuple(server_time,params)) AS meta
  FROM source.event_proto
  PREWHERE app_id='com.rockbite.getthemout'
    AND time >= fromUnixTimestamp64Milli({start:Int64}) AND time < fromUnixTimestamp64Milli({end:Int64})
    AND event_name IN ('session_start','level_start','ad_watch','purchase')
  WHERE env IN ('prod','production') AND user_id!='' AND positionCaseInsensitive(user_id,'preloaded')=0
    AND server_time <= time + INTERVAL 1 HOUR
    AND (event_name!='ad_watch' OR lower(trim(BOTH '"' FROM JSONExtractRaw(params,'is_banner'))) NOT IN ('true','1'))
  GROUP BY user_id,event_name,time
)
WHERE kind!='purchase' OR lower(trim(BOTH '"' FROM JSONExtractRaw(p,'test'))) IN ('false','0')
SETTINGS max_threads=2,max_execution_time=30,max_memory_usage=268435456,max_bytes_to_read=1073741824,
  max_result_bytes=67108864,output_format_json_quote_64bit_integers=0
FORMAT JSONEachRow
