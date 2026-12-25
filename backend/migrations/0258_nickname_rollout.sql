-- The API performs the bulk work after it starts listening. All replicas
-- share one checkpoint, including the gate for nickname searches.
CREATE TABLE nickname_rollout (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_player_id text NOT NULL DEFAULT '',
  ready_at timestamptz
);
INSERT INTO nickname_rollout DEFAULT VALUES;
