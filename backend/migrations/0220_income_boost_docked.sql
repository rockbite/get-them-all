LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description)
SELECT 'income_boost_docked', 'flag', 'false'::jsonb, '[]'::jsonb, 0,
  'Campaign income boost HUD. False (default/control) shows the original lower-left tile. True attaches a blue button above the center of the upgrade tray and moves the left HUD entries down. The face shows the time added per claim; while active, the countdown appears below it and the fill shows banked time against one hour. Both groups use the same rewards and tickets. Takes effect on the next launch of a supporting client.'
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
