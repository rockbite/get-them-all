LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT key, 'number', to_jsonb(minutes), '[]'::jsonb, 0, description,
  json_build_object('type', 'integer', 'minimum', 1, 'default', minutes)
FROM (VALUES
  ('lte_x2_boost_rewarded_ad_duration', 30, 'LTE X2 boost rewarded ad duration in whole minutes per claim.'),
  ('campaign_x2_boost_rewarded_ad_duration', 5, 'Campaign X2 boost rewarded ad duration in whole minutes per claim, before the Boost Timer upgrade.')
) AS defaults(key, minutes, description)
WHERE NOT EXISTS (SELECT 1 FROM remote_config WHERE remote_config.key = defaults.key)
ORDER BY minutes DESC
LIMIT (SELECT greatest(0, 200 - count(*)) FROM remote_config);
