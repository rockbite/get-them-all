LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key,kind,value,groups,test,description,schema)
SELECT 'campaign_leaderboard_tabs','string','"location,global"'::jsonb,'[]'::jsonb,0,
  'Visible campaign leaderboard tabs in display order. Enter a comma-separated list of location, join and global. Omit a tab to hide it. The first tab opens by default. Changes apply the next time the leaderboard opens.',
  '{"type":"string","default":"location,global","examples":["join,global","global,location","location,join,global"]}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
