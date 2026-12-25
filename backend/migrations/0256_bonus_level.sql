LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT 'bonus_level_enabled', 'flag', 'true'::jsonb, '[]'::jsonb, 0,
  'Offer Bonus Level! after finishing campaign level 2, using rescue puzzle 1. True enables Play bonus or Next level; false retains the normal level-completion dialog. Other campaign levels are unchanged. Bonus gems remain prototype-only.',
  '{"type":"boolean","default":true}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
