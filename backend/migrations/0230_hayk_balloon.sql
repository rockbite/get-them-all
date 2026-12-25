LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT 'hayk_balloon_enabled', 'flag', 'false'::jsonb, '[]'::jsonb, 0,
  'Hayk campaign balloon experiment. False preserves the baseline. True uses 150 seconds of calculated income times Balloon Cargo, or 200 and 220 seconds for the first offers in campaign levels 2 and 3 respectively. Visits last 30 seconds, with a wider teal HUD tile, attached timer and a 3D balloon beside the wheel. First arrivals in levels 2 and 3 wait for 50 and 10 purchased station ranks respectively, then 30 active seconds. Later arrivals retain the normal cooldown.',
  '{"type":"boolean","default":false}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
