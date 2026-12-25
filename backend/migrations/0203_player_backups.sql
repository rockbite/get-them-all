ALTER TABLE players
  ADD COLUMN recovery_hash bytea UNIQUE,
  ADD COLUMN firebase_subject text UNIQUE,
  ADD COLUMN firebase_method text,
  ADD COLUMN backup_revision integer NOT NULL DEFAULT 0,
  ADD COLUMN backup_time timestamptz,
  ADD COLUMN backup jsonb;

-- Each recovered installation gets a separate bearer. Existing devices stay signed in.
CREATE TABLE player_sessions (
  player_id text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  secret_hash bytea NOT NULL,
  PRIMARY KEY (player_id, secret_hash)
);
