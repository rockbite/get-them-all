ALTER TABLE config_experiments
  ADD COLUMN paused_at timestamptz,
  ADD COLUMN learning_note text NOT NULL DEFAULT '',
  ADD CHECK (paused_at IS NULL OR (started_at IS NOT NULL AND stopped_at IS NULL));
