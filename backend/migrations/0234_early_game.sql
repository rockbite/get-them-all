LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO remote_config (key, kind, value, groups, test, description, schema)
SELECT 'early_game_enabled', 'flag', 'false'::jsonb, '[]'::jsonb, 0,
  'Combined early game, saved once for fresh campaigns. Enables the full Hayk balloon treatment, V9 wheel prices in campaign levels 1–3, 30% faster walking in levels 1–2, and installed wheel carryover from level 1 to 2 and from 2 to 3. Level 4 resumes standard wheel pricing and reset rules. Interstitials unlock after the first level-2 scavenger has gone, with a fallback at level 3, 20% station progress, or any later level. The first Play with Ads choice attempts an interstitial immediately after its dialog closes. Rewarded ads retain their existing cooldown; other interstitial rules are unchanged. Keep standalone early_v9_wheel and hayk_balloon_enabled off for this experiment.',
  '{"type":"boolean","default":false}'::json
WHERE (SELECT count(*) FROM remote_config) < 200
ON CONFLICT (key) DO NOTHING;
