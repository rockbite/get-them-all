SET LOCAL lock_timeout = '2s';

CREATE TABLE player_nicknames (
  history_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  nickname text NOT NULL,
  normalized_name text GENERATED ALWAYS AS (lower(nickname)) STORED,
  valid_from timestamptz,
  valid_to timestamptz
);
-- Both indexes are built on the empty table, before attaching the writer.
CREATE UNIQUE INDEX player_nicknames_current ON player_nicknames(player_id) WHERE valid_to IS NULL;
CREATE INDEX player_nicknames_history ON player_nicknames(player_id, history_id DESC);

-- The player write already holds the row lock. This also covers older API
-- replicas during a rolling deployment and imports in the backup endpoint.
CREATE FUNCTION track_player_nickname() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous_name text := OLD.public_profile->>'name';
  next_name text := NEW.public_profile->>'name';
  changed_at timestamptz := clock_timestamp();
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    DELETE FROM player_nicknames WHERE player_id=NEW.id;
    RETURN NULL;
  END IF;
  IF TG_OP='UPDATE' THEN
    UPDATE player_nicknames SET valid_to=changed_at WHERE player_id=NEW.id AND valid_to IS NULL;
    IF NOT FOUND AND previous_name IS NOT NULL THEN
      INSERT INTO player_nicknames(player_id,nickname,valid_to) VALUES(NEW.id,previous_name,changed_at);
    END IF;
  END IF;
  IF next_name IS NOT NULL THEN
    INSERT INTO player_nicknames(player_id,nickname,valid_from)
      VALUES(NEW.id,next_name,CASE WHEN TG_OP='INSERT' THEN NEW.created_at ELSE changed_at END);
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER nickname_registration AFTER INSERT ON players
  FOR EACH ROW WHEN (NEW.public_profile->>'name' IS NOT NULL) EXECUTE FUNCTION track_player_nickname();
CREATE TRIGGER nickname_change AFTER UPDATE OF public_profile, deleted_at ON players
  FOR EACH ROW WHEN (OLD.public_profile->>'name' IS DISTINCT FROM NEW.public_profile->>'name'
    OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at) EXECUTE FUNCTION track_player_nickname();
