-- The singleton serializes UTC day changes against accepted player updates.
CREATE TABLE campaign_league_calendar (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  day date NOT NULL,
  join_window_days integer NOT NULL DEFAULT 7 CHECK (join_window_days > 0)
);
INSERT INTO campaign_league_calendar(day) VALUES ((now() AT TIME ZONE 'UTC')::date);

CREATE TABLE campaign_league_players (
  id text PRIMARY KEY REFERENCES players ON DELETE CASCADE,
  highest_level bigint NOT NULL,
  current_city bigint NOT NULL,
  week_city bigint NOT NULL,
  join_group date,
  active boolean NOT NULL,
  points bigint NOT NULL DEFAULT 0,
  reached_at timestamptz NOT NULL
);
CREATE INDEX campaign_league_city ON campaign_league_players(week_city) WHERE active;
CREATE INDEX campaign_league_join ON campaign_league_players(join_group) WHERE active;

CREATE FUNCTION campaign_join_group(joined timestamptz, days integer) RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT date_bin(days * interval '1 day', joined AT TIME ZONE 'UTC', timestamp '1970-01-05')::date
$$;
-- Keep reports arriving during installation behind the backfill and trigger creation.
LOCK TABLE players IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO campaign_league_players
SELECT id, campaign_score/10000, (campaign_score/10000-1)/7, (campaign_score/10000-1)/7,
       campaign_join_group(created_at,join_window_days), true, 0, now()
FROM players CROSS JOIN campaign_league_calendar
WHERE campaign_score IS NOT NULL AND public_profile @> '{"introduced":true}'
  AND NOT blocked AND deleted_at IS NULL;

CREATE VIEW campaign_league_groups AS
SELECT id, 'location'::text AS tab, week_city::text AS cohort, points, reached_at
FROM campaign_league_players WHERE active
UNION ALL
SELECT id, 'join' AS tab, join_group::text AS cohort, points, reached_at
FROM campaign_league_players WHERE active AND join_group IS NOT NULL;

CREATE VIEW campaign_league_ranks AS
SELECT *, row_number() OVER (PARTITION BY tab,cohort ORDER BY points DESC,reached_at,id COLLATE "C") AS place
FROM campaign_league_groups;

CREATE TABLE campaign_league_snapshots (
  day date NOT NULL, final boolean NOT NULL, tab text NOT NULL, cohort text NOT NULL,
  id text NOT NULL, place bigint NOT NULL, points bigint NOT NULL,
  PRIMARY KEY(day,final,tab,id)
);

CREATE FUNCTION advance_campaign_league(target date) RETURNS date
LANGUAGE plpgsql AS $$
DECLARE current_day date;
BEGIN
  SELECT day INTO current_day FROM campaign_league_calendar WHERE day >= target FOR SHARE;
  IF FOUND THEN RETURN current_day; END IF;
  SELECT day INTO current_day FROM campaign_league_calendar FOR UPDATE;
  WHILE current_day < target LOOP
    current_day := current_day + 1;
    IF extract(isodow FROM current_day) = 1 THEN
      INSERT INTO campaign_league_snapshots
        SELECT current_day,true,tab,cohort,id,place,points FROM campaign_league_ranks;
      UPDATE campaign_league_players SET week_city=current_city, points=0,
        reached_at=current_day::timestamp AT TIME ZONE 'UTC';
    END IF;
    INSERT INTO campaign_league_snapshots
      SELECT current_day,false,tab,cohort,id,place,points FROM campaign_league_ranks;
  END LOOP;
  UPDATE campaign_league_calendar SET day=current_day;
  RETURN current_day;
END $$;

CREATE FUNCTION track_campaign_league() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  accepted timestamptz := clock_timestamp();
  level bigint := NEW.campaign_score/10000;
  city bigint := (level-1)/7;
  eligible boolean := coalesce(NEW.public_profile @> '{"introduced":true}',false)
    AND level IS NOT NULL AND NOT NEW.blocked AND NEW.deleted_at IS NULL;
BEGIN
  PERFORM advance_campaign_league((accepted AT TIME ZONE 'UTC')::date);
  IF NOT eligible THEN
    UPDATE campaign_league_players SET active=false WHERE id=NEW.id;
    RETURN NULL;
  END IF;
  INSERT INTO campaign_league_players(id,highest_level,current_city,week_city,join_group,active,reached_at)
    SELECT NEW.id,level,city,city,campaign_join_group(NEW.created_at,join_window_days),true,accepted
    FROM campaign_league_calendar
  ON CONFLICT(id) DO UPDATE SET
    points=campaign_league_players.points + greatest(0, level-campaign_league_players.highest_level),
    reached_at=CASE WHEN level>campaign_league_players.highest_level THEN accepted ELSE campaign_league_players.reached_at END,
    current_city=city, highest_level=greatest(level,campaign_league_players.highest_level), active=true;
  RETURN NULL;
END $$;
CREATE TRIGGER campaign_league_progress AFTER UPDATE ON players FOR EACH ROW
WHEN ((NEW.campaign_score/10000,NEW.public_profile->'introduced',NEW.blocked,NEW.deleted_at) IS DISTINCT FROM
      (OLD.campaign_score/10000,OLD.public_profile->'introduced',OLD.blocked,OLD.deleted_at))
EXECUTE FUNCTION track_campaign_league();
CREATE TRIGGER campaign_league_entry AFTER INSERT ON players FOR EACH ROW
WHEN (NEW.campaign_score IS NOT NULL) EXECUTE FUNCTION track_campaign_league();
