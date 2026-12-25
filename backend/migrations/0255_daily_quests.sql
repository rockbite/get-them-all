LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT 'daily_quests_enabled', 'flag', 'false'::jsonb, '[]'::jsonb, 0,
  'Enable daily quests from campaign level 5. Requires a successful config fetch on launch.',
  '{"type":"boolean","default":false}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
