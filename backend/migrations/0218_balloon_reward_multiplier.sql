LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;

-- Retire the old default once released. A running experiment still owns its key.
DELETE FROM remote_config
WHERE key = 'level_3_scavenger_value' AND groups = '[]'::jsonb
  AND NOT EXISTS (SELECT 1 FROM config_experiment_keys WHERE key = 'level_3_scavenger_value');

INSERT INTO remote_config (key, kind, value, groups, test)
SELECT 'balloon_reward_multiplier', 'number', '1'::jsonb, '[]'::jsonb, 0
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
