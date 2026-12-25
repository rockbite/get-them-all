ALTER TABLE players
  ADD COLUMN reset_revision integer NOT NULL DEFAULT 0,
  ADD COLUMN reset_request uuid,
  ADD COLUMN deleted_at timestamptz;
