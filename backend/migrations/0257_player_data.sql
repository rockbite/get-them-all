SET LOCAL lock_timeout = '2s';

CREATE TABLE player_data_actions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE,
  request_hash text NOT NULL,
  actor text NOT NULL,
  player_id text NOT NULL,
  source_id bigint REFERENCES player_data_actions(id),
  operation text NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL,
  completed_at timestamptz NOT NULL,
  before_revision integer NOT NULL,
  after_revision integer NOT NULL,
  result_ref text NOT NULL
);
CREATE INDEX player_data_history ON player_data_actions(player_id, created_at DESC, id DESC);

CREATE TABLE player_data_backups (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action_id bigint NOT NULL UNIQUE REFERENCES player_data_actions(id),
  player_id text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  schema_version integer NOT NULL,
  snapshot jsonb NOT NULL,
  changed_fields jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX player_data_cleanup ON player_data_backups(expires_at, id);
CREATE INDEX player_data_owner ON player_data_backups(player_id);

-- Also cover older API replicas and the in-game tombstone path during a rolling deploy.
CREATE FUNCTION erase_player_data_backups() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM player_data_backups WHERE player_id = NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER erase_player_data AFTER UPDATE OF deleted_at ON players
FOR EACH ROW WHEN (NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION erase_player_data_backups();
