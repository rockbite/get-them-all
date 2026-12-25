-- Keep every revision. The worker merges orders across tables and delivery
-- shards, applies refunds, and attributes purchases by store time.
WITH receipts AS (
    SELECT user_id, server_time, params, simpleJSONExtractString(params,'order_id') AS store_order,
        simpleJSONExtractString(params,'sku') AS product,
        toFloat64OrNull(trim(BOTH '"' FROM simpleJSONExtractRaw(params,'value_usd'))) AS price,
        lower(trim(BOTH '"' FROM simpleJSONExtractRaw(params,'is_refunded'))) IN ('true','1') AS refund_flag,
        lower(trim(BOTH '"' FROM simpleJSONExtractRaw(params,'test'))) AS test_flag
    FROM source.event_proto
    PREWHERE event_name='purchase' AND $window
    UNION ALL
    SELECT user_id, server_time, params, order_id, sku,
        if(simpleJSONHas(params,'failed:value_usd'), NULL, toFloat64(value_usd)),
        toUInt8(is_refunded), toString(toUInt8(test))
    FROM source.purchase
    PREWHERE $window
)
SELECT hex(SHA256(user_id)) AS uid, toUnixTimestamp64Milli(server_time) AS received,
    hex(SHA256(coalesce(nullIf(store_order,''),simpleJSONExtractString(params,'transaction_id')))) AS txn,
    product AS item,
    toInt64OrNull(trim(BOTH '"' FROM simpleJSONExtractRaw(params,'purchase_time'))) AS ms,
    price AS usd, refund_flag AS refunded, test_flag AS test
FROM receipts
WHERE match(product,'^com[.]rockbite[.]getthemout[.]lte_offer_[0-9]{1,8}$')
    AND txn != hex(SHA256(''))
