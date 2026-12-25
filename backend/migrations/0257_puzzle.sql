LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT 'puzzle', 'flag', 'false'::jsonb, '[]'::jsonb, 0,
  'Disabled by default. Set true to enable the Bonus Level! invitation after campaign levels 2–11: level 2 offers puzzle 1, level 3 puzzle 2, through level 11 puzzle 10. Level 1 and levels 12 onward have no bonus puzzle. False disables these invitations; puzzle cheat buttons remain available. Replaces bonus_level_enabled for updated clients. Bonus gems remain prototype-only.',
  '{"type":"boolean","default":false}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
