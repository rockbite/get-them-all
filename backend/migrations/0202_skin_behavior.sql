ALTER TABLE content_assets DROP CONSTRAINT content_assets_file_check;
ALTER TABLE content_assets ADD CONSTRAINT content_assets_file_check
  CHECK (file = 'behavior.mjs' OR file ~ '^[a-z0-9][a-z0-9-]*\.(webp|glb)$');
