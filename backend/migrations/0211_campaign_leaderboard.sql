-- The low four digits hold station upgrades. Players in the same venue share
-- its station count and cap, so their upgrade totals order their fractions exactly.
ALTER TABLE players ADD COLUMN campaign_score bigint, ADD COLUMN detected_country text;
CREATE FUNCTION campaign_rank_score(campaign jsonb) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
  venue int;
  stations jsonb := campaign #> '{run,stations}';
  station_count int[] := ARRAY[1,2,3,4,5,7,10];
  station_cap int[] := ARRAY[25,50,75,150,150,150,250];
  total int;
BEGIN
  IF (campaign->>'location') !~ '^[0-9]{1,9}$' OR
     (campaign->>'levelIndex') !~ '^[0-6]$' THEN RETURN NULL; END IF;
  venue := (campaign->>'levelIndex')::int + 1;
  IF jsonb_typeof(stations) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  IF jsonb_array_length(stations) <> station_count[venue] THEN RETURN NULL; END IF;
  SELECT sum(n) INTO total FROM (
    SELECT CASE WHEN jsonb_typeof(v)='number' AND v::text ~ '^[0-9]{1,3}$'
                THEN v::text::int END n FROM jsonb_array_elements(stations) v
  ) ranks HAVING count(n)=station_count[venue] AND max(n)<=station_cap[venue];
  RETURN ((campaign->>'location')::bigint * 7 + venue) * 10000 + total;
END $$;

CREATE FUNCTION rank_campaign_backup() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE score bigint := campaign_rank_score(NEW.backup->'campaign');
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN NEW.campaign_score := NULL;
  ELSIF NEW.reset_revision <> OLD.reset_revision THEN NEW.campaign_score := score;
  ELSE NEW.campaign_score := greatest(NEW.campaign_score, score); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rank_campaign_backup BEFORE UPDATE OF backup ON players
FOR EACH ROW EXECUTE FUNCTION rank_campaign_backup();

UPDATE players SET campaign_score=campaign_rank_score(backup->'campaign')
WHERE backup IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX players_campaign_rank ON players(campaign_score DESC, id COLLATE "C" DESC)
WHERE campaign_score IS NOT NULL AND NOT blocked AND deleted_at IS NULL;

-- Coalesced changes let Redis catch up after a worker restart or a lost write.
-- The indexed players table remains sufficient to serve a read during recovery.
CREATE TABLE campaign_rank_changes (player_id text PRIMARY KEY);
CREATE FUNCTION queue_campaign_rank() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO campaign_rank_changes VALUES (NEW.id)
    ON CONFLICT (player_id) DO UPDATE SET player_id=EXCLUDED.player_id;
  RETURN NULL;
END $$;
CREATE TRIGGER campaign_rank_changed AFTER UPDATE ON players
FOR EACH ROW WHEN ((OLD.campaign_score,OLD.blocked,OLD.deleted_at)
  IS DISTINCT FROM (NEW.campaign_score,NEW.blocked,NEW.deleted_at))
EXECUTE FUNCTION queue_campaign_rank();
CREATE TRIGGER campaign_rank_added AFTER INSERT ON players
FOR EACH ROW WHEN (NEW.campaign_score IS NOT NULL) EXECUTE FUNCTION queue_campaign_rank();

-- Only the index synchronizer writes this generation. Player writes stay independent.
CREATE TABLE campaign_rank_index (singleton boolean PRIMARY KEY CHECK (singleton), version bigint NOT NULL);
INSERT INTO campaign_rank_index VALUES (true, 1);
