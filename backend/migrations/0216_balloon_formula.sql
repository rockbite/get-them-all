-- Make the control editable before an operator starts the experiment.
LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test)
SELECT 'balloon_formula', 'string', '""'::jsonb, '[]'::jsonb, 0
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
