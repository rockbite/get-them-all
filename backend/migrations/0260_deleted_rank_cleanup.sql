SET LOCAL lock_timeout = '2s';

-- Live boards already exclude tombstones in the deleting transaction. Immutable
-- league checkpoints can only be purged once their cutoff jobs have finished.
CREATE TABLE deleted_rank_cleanup (player_id text PRIMARY KEY);
CREATE TABLE deletion_rollout (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_action bigint NOT NULL DEFAULT 0,
  scrubbed boolean NOT NULL DEFAULT false
);
INSERT INTO deletion_rollout DEFAULT VALUES;

CREATE FUNCTION retire_deleted_ranks() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM campaign_league_players WHERE id=NEW.id;
  INSERT INTO deleted_rank_cleanup VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE TRIGGER retire_deleted_ranks AFTER UPDATE OF deleted_at ON players
FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION retire_deleted_ranks();
