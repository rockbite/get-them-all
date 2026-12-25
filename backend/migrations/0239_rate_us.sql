LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT 'rate_us_all_ratings_to_store', 'flag', 'false'::jsonb, '[]'::jsonb, 0,
  'Rate Us on Android and iOS. False sends 1–4 stars to support and 5 stars to the store. True sends every rating to the store.',
  '{"type":"boolean","default":false}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
