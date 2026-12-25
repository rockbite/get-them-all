LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT 'lte_super_door_mini_offer_enabled', 'flag', 'true'::jsonb, '[]'::jsonb, 0,
  'Show the periodic Super Door mini offer in limited-time events. Read on launch.',
  '{"type":"boolean","default":true}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
