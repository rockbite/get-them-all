LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT 'early_v9_wheel', 'flag', 'false'::jsonb, '[]'::jsonb, 0,
  'For fresh campaigns only. True applies the 0.1.9 wheel dock prices in Subway and Bus Interchange and carries installed Subway ranks into Bus. Passengers walk 30% faster in these two venues. Both groups use the standard Ambulance Bay entry. Each campaign saves its choice at creation.',
  '{"type":"boolean","default":false}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
