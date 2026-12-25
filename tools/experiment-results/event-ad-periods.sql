-- Checking delivery counts and newest arrivals avoids rescanning the large params
-- column for finished hours unless more ad telemetry arrives or duplicates merge.
SELECT toUnixTimestamp64Milli(toStartOfHour(time)::DateTime64(3)) AS hour,
  count() AS rows, max(toUnixTimestamp64Milli(server_time)) AS latest
FROM source.event_proto
PREWHERE app_id='com.rockbite.getthemout' AND event_name='ad_watch'
  AND time >= fromUnixTimestamp64Milli({start:Int64}) AND time < fromUnixTimestamp64Milli({end:Int64})
  AND time <= fromUnixTimestamp64Milli({checked:Int64})
WHERE env IN ('prod','production') AND user_id!='' AND positionCaseInsensitive(user_id,'preloaded')=0
  AND server_time <= fromUnixTimestamp64Milli({scanEnd:Int64})
GROUP BY hour ORDER BY hour
SETTINGS max_threads=2,max_execution_time=30,max_memory_usage=268435456,max_bytes_to_read=1073741824,
  output_format_json_quote_64bit_integers=0
FORMAT JSONEachRow
