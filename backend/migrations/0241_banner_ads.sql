LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT 'banner_ads_enabled', 'flag', 'false'::jsonb, '[]'::jsonb, 0,
  'Enable native bottom banners at 48 hours from first play. Purchasers and players who earned a rewarded video are exempt. Read on launch.',
  '{"type":"boolean","default":false}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
