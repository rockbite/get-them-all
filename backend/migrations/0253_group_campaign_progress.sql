-- Keep the packed Global score at the time of each group checkpoint. Earlier
-- checkpoints have only weekly points and retain their original finishing order.
SET LOCAL statement_timeout = '5min';
LOCK TABLE players IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE campaign_league_players ADD COLUMN campaign_score bigint;
ALTER TABLE campaign_league_weeks ADD COLUMN campaign_score bigint;
ALTER TABLE campaign_league_day_history ADD COLUMN campaign_score bigint;
ALTER TABLE campaign_league_cutoff_players ADD COLUMN campaign_score bigint;
ALTER TABLE campaign_league_snapshots ADD COLUMN campaign_score bigint;

CREATE OR REPLACE FUNCTION record_campaign_league_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE removal_day date;
BEGIN
  IF TG_OP='DELETE' THEN
    SELECT greatest(day,(clock_timestamp() AT TIME ZONE 'UTC')::date) INTO removal_day
      FROM campaign_league_calendar FOR SHARE;
    UPDATE campaign_league_weeks SET through_day=removal_day WHERE week=OLD.week AND id=OLD.id;
    RETURN NULL;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF NEW.week<>OLD.week THEN
      UPDATE campaign_league_weeks SET through_day=NEW.accepted_day WHERE week=OLD.week AND id=OLD.id;
    ELSIF NEW.accepted_day>OLD.accepted_day THEN
      INSERT INTO campaign_league_day_history VALUES
        (OLD.week,OLD.id,OLD.accepted_day,NEW.accepted_day,OLD.week_city,OLD.current_city,
         OLD.join_group,OLD.points,OLD.reached_at,OLD.active,OLD.campaign_score);
    END IF;
  END IF;
  INSERT INTO campaign_league_weeks VALUES
    (NEW.week,NEW.id,NEW.accepted_day,NULL,NEW.week_city,NEW.current_city,NEW.join_group,NEW.points,NEW.reached_at,NEW.active,NEW.campaign_score)
  ON CONFLICT(week,id) DO UPDATE SET since_day=excluded.since_day,through_day=NULL,week_city=excluded.week_city,
    current_city=excluded.current_city,join_group=excluded.join_group,points=excluded.points,
    reached_at=excluded.reached_at,active=excluded.active,campaign_score=excluded.campaign_score;
  RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION track_campaign_league() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  calendar_day date; window_days integer; accepted timestamptz; entry_day date; entry_week date;
  level bigint := NEW.campaign_score/10000;
  city bigint := (level-1)/7;
  eligible boolean := coalesce(NEW.public_profile @> '{"introduced":true}',false)
    AND level IS NOT NULL AND NOT NEW.blocked AND NEW.deleted_at IS NULL;
BEGIN
  SELECT day,join_window_days INTO calendar_day,window_days FROM campaign_league_calendar FOR SHARE;
  accepted := clock_timestamp();
  entry_day := greatest(calendar_day,(accepted AT TIME ZONE 'UTC')::date);
  entry_week := campaign_league_week(entry_day);
  -- An explicitly advanced staging calendar keeps the same within-day tie order.
  IF calendar_day>(accepted AT TIME ZONE 'UTC')::date THEN
    accepted := (entry_day + (accepted AT TIME ZONE 'UTC')::time) AT TIME ZONE 'UTC';
  END IF;
  IF NOT eligible THEN
    UPDATE campaign_league_players SET active=false,accepted_day=entry_day,week=entry_week,
      week_city=CASE WHEN week<entry_week THEN current_city ELSE week_city END,
      points=CASE WHEN week<entry_week THEN 0 ELSE points END,
      reached_at=CASE WHEN week<entry_week THEN entry_week::timestamp AT TIME ZONE 'UTC' ELSE reached_at END
      WHERE id=NEW.id AND active;
    RETURN NULL;
  END IF;
  INSERT INTO campaign_league_players AS stored(id,highest_level,current_city,week_city,join_group,active,points,reached_at,week,accepted_day,campaign_score)
    VALUES (NEW.id,level,city,city,campaign_join_group(NEW.created_at,window_days),true,0,accepted,entry_week,entry_day,NEW.campaign_score)
  ON CONFLICT(id) DO UPDATE SET
    week_city=CASE WHEN stored.week<entry_week THEN stored.current_city ELSE stored.week_city END,
    points=(CASE WHEN stored.week<entry_week THEN 0 ELSE stored.points END)+greatest(0,level-stored.highest_level),
    reached_at=CASE WHEN level>stored.highest_level THEN accepted WHEN stored.week<entry_week THEN entry_week::timestamp AT TIME ZONE 'UTC' ELSE stored.reached_at END,
    current_city=city,highest_level=greatest(level,stored.highest_level),campaign_score=excluded.campaign_score,active=true,week=entry_week,accepted_day=entry_day;
  RETURN NULL;
END $$;

DROP TRIGGER campaign_league_progress ON players;
CREATE TRIGGER campaign_league_progress AFTER UPDATE ON players FOR EACH ROW
WHEN ((NEW.campaign_score,NEW.public_profile->'introduced',NEW.blocked,NEW.deleted_at) IS DISTINCT FROM
      (OLD.campaign_score,OLD.public_profile->'introduced',OLD.blocked,OLD.deleted_at))
EXECUTE FUNCTION track_campaign_league();

-- Enter the new scoring system on the current league day. The history trigger
-- preserves the old state for any earlier midnight that still needs processing.
UPDATE campaign_league_players l SET campaign_score=p.campaign_score,
  accepted_day=campaign_league_day(),week=campaign_league_week(campaign_league_day()),
  week_city=CASE WHEN l.week<campaign_league_week(campaign_league_day()) THEN l.current_city ELSE l.week_city END,
  points=CASE WHEN l.week<campaign_league_week(campaign_league_day()) THEN 0 ELSE l.points END,
  reached_at=CASE WHEN l.week<campaign_league_week(campaign_league_day())
    THEN campaign_league_week(campaign_league_day())::timestamp AT TIME ZONE 'UTC' ELSE l.reached_at END
FROM players p WHERE p.id=l.id AND l.active;

CREATE OR REPLACE VIEW campaign_league_groups AS
  WITH current_week AS (SELECT campaign_league_week(campaign_league_day()) AS week)
  SELECT p.id,g.tab,g.cohort,CASE WHEN p.week=w.week THEN p.points ELSE 0 END AS points,
    CASE WHEN p.week=w.week THEN p.reached_at ELSE w.week::timestamp AT TIME ZONE 'UTC' END AS reached_at,w.week,p.campaign_score
  FROM campaign_league_players p CROSS JOIN current_week w
  CROSS JOIN LATERAL (VALUES
    ('location', (CASE WHEN p.week=w.week THEN p.week_city ELSE p.current_city END)::text),
    ('join',p.join_group::text)) g(tab,cohort)
  WHERE p.active AND g.cohort IS NOT NULL;

CREATE OR REPLACE VIEW campaign_league_ranks AS
  SELECT id,tab,cohort,points,reached_at,
    row_number() OVER (PARTITION BY tab,cohort ORDER BY campaign_score DESC,id COLLATE "C" DESC) AS place,
    campaign_score
  FROM campaign_league_groups;
