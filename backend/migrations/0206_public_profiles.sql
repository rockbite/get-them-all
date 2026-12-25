ALTER TABLE players ADD COLUMN public_profile jsonb;

-- Old backups always contained a profile, including the untouched Conductor placeholder.
UPDATE players SET public_profile = (backup->'profile') || '{"introduced":true}'::jsonb
WHERE deleted_at IS NULL AND backup->'profile' IS NOT NULL
AND backup->'profile' <> '{"name":"Conductor","avatar":"rail-conductor"}'::jsonb;

-- Preserve the exact portrait that the previous client drew for the latest event.
UPDATE players p SET public_profile = jsonb_build_object(
  'name', m.display_name, 'avatar', (ARRAY['admiral','army-officer','astronaut','beekeeper','bellhop','candidate','construction','dispatcher','executive','explorer','ferry-captain','firefighter','ground-crew','hazmat','inspector','marine','mayor','medic','nurse','pilot','police','rail-conductor','smiling-president','surgeon','transit-driver','transit-vest'])[1 + m.avatar_seed % 26], 'introduced', false)
FROM (SELECT DISTINCT ON (player_id) player_id, display_name, avatar_seed FROM bucket_members
      ORDER BY player_id, joined_at DESC, occurrence_id DESC) m
WHERE p.id=m.player_id AND p.deleted_at IS NULL AND p.public_profile IS NULL;
