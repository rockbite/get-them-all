-- The calendar enforces exclusive windows. Attribute event-only store tiers by
-- store purchase time, retaining the receipt's USD conversion across retries.
WITH receipts AS (
  SELECT
    coalesce(nullIf(JSONExtractString(params,'order_id'),''), nullIf(JSONExtractString(params,'transaction_id'),'')) AS txn,
    JSONExtractString(params,'sku') AS product,
    toInt64OrNull(trim(BOTH '"' FROM JSONExtractRaw(params,'purchase_time'))) AS bought,
    toFloat64OrNull(trim(BOTH '"' FROM JSONExtractRaw(params,'value_usd'))) AS price,
    lower(trim(BOTH '"' FROM JSONExtractRaw(params,'is_refunded'))) IN ('true','1') AS refunded,
    lower(trim(BOTH '"' FROM JSONExtractRaw(params,'test'))) AS test_flag,
    server_time
  FROM source.event_proto
  PREWHERE app_id='com.rockbite.getthemout' AND event_name='purchase'
    AND time >= fromUnixTimestamp64Milli({start:Int64})
    AND time <= fromUnixTimestamp64Milli({scanEnd:Int64})
  WHERE env IN ('prod','production') AND positionCaseInsensitive(user_id,'preloaded')=0
    AND match(product,'^com[.]rockbite[.]getthemout[.]lte_offer_[0-9]{1,8}$')
), paid AS (
  SELECT txn, argMax(product,server_time) AS sku,
    argMaxIf(toNullable(price),server_time,isFinite(price) AND price>=0) AS usd_value
  FROM receipts
  WHERE txn IS NOT NULL
  GROUP BY txn
  HAVING max(refunded)=0 AND countIf(test_flag IN ('false','0'))>0 AND countIf(test_flag IN ('true','1'))=0
    AND min(bought)>={start:Int64} AND min(bought)<{end:Int64} AND min(bought)<={checked:Int64}
)
SELECT sku, count() AS purchases, sum(ifNull(usd_value,0)) AS usd, countIf(isNull(usd_value)) AS unpriced
FROM paid GROUP BY sku ORDER BY usd DESC,sku
SETTINGS max_threads=2,max_execution_time=30,max_memory_usage=268435456,max_bytes_to_read=1073741824,
  output_format_json_quote_64bit_integers=0
FORMAT JSONEachRow
