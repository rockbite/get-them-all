LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;

-- Puzzle activation now belongs to a published balance mutation. Preserve any
-- running legacy experiment's reservation until its operator ends it.
DELETE FROM remote_config
WHERE key = 'puzzle' AND groups = '[]'::jsonb
  AND NOT EXISTS (SELECT 1 FROM config_experiment_keys WHERE key = 'puzzle');
