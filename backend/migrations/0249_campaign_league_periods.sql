-- Install over 0248, including its already-published daily and final ranks.
SET LOCAL statement_timeout = '5min';
LOCK TABLE players IN SHARE ROW EXCLUSIVE MODE;

CREATE FUNCTION campaign_league_week(day date) RETURNS date LANGUAGE sql IMMUTABLE STRICT
AS $$ SELECT day - (extract(isodow FROM day)::integer - 1) $$;

CREATE FUNCTION campaign_league_day() RETURNS date LANGUAGE sql STABLE AS $$
  SELECT greatest(day,(transaction_timestamp() AT TIME ZONE 'UTC')::date) FROM campaign_league_calendar
$$;

ALTER TABLE campaign_league_players ADD COLUMN week date;
ALTER TABLE campaign_league_players ADD COLUMN accepted_day date;
UPDATE campaign_league_players SET week=campaign_league_week(day), accepted_day=day FROM campaign_league_calendar;
ALTER TABLE campaign_league_players ALTER COLUMN week SET NOT NULL;
ALTER TABLE campaign_league_players ALTER COLUMN accepted_day SET NOT NULL;

-- The latest player row supports cheap membership lookup. Weekly records are created
-- lazily on the first accepted change; an idle player carries their last city forward.
CREATE TABLE campaign_league_weeks (
  week date NOT NULL, id text NOT NULL, since_day date NOT NULL, through_day date,
  week_city bigint NOT NULL, current_city bigint NOT NULL, join_group date,
  points bigint NOT NULL, reached_at timestamptz NOT NULL, active boolean NOT NULL,
  PRIMARY KEY(week,id)
);
CREATE INDEX campaign_league_weeks_expiry ON campaign_league_weeks(through_day) WHERE through_day IS NOT NULL;
-- Only the last accepted state of each UTC day is needed to reconstruct midnight.
CREATE TABLE campaign_league_day_history (LIKE campaign_league_weeks INCLUDING DEFAULTS,
  PRIMARY KEY(week,id,since_day), CHECK (through_day IS NOT NULL));
CREATE INDEX campaign_league_history_expiry ON campaign_league_day_history(through_day);
INSERT INTO campaign_league_weeks
  SELECT week,id,accepted_day,NULL,week_city,current_city,join_group,points,reached_at,active
  FROM campaign_league_players;

CREATE FUNCTION record_campaign_league_state() RETURNS trigger LANGUAGE plpgsql AS $$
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
         OLD.join_group,OLD.points,OLD.reached_at,OLD.active);
    END IF;
  END IF;
  INSERT INTO campaign_league_weeks VALUES
    (NEW.week,NEW.id,NEW.accepted_day,NULL,NEW.week_city,NEW.current_city,NEW.join_group,NEW.points,NEW.reached_at,NEW.active)
  ON CONFLICT(week,id) DO UPDATE SET since_day=excluded.since_day,through_day=NULL,week_city=excluded.week_city,
    current_city=excluded.current_city,join_group=excluded.join_group,points=excluded.points,
    reached_at=excluded.reached_at,active=excluded.active;
  RETURN NULL;
END $$;
CREATE TRIGGER campaign_league_keep_state AFTER INSERT OR UPDATE OR DELETE ON campaign_league_players
  FOR EACH ROW EXECUTE FUNCTION record_campaign_league_state();

CREATE OR REPLACE VIEW campaign_league_groups AS
  WITH current_week AS (SELECT campaign_league_week(campaign_league_day()) AS week)
  SELECT p.id,g.tab,g.cohort,CASE WHEN p.week=w.week THEN p.points ELSE 0 END AS points,
    CASE WHEN p.week=w.week THEN p.reached_at ELSE w.week::timestamp AT TIME ZONE 'UTC' END AS reached_at,w.week
  FROM campaign_league_players p CROSS JOIN current_week w
  CROSS JOIN LATERAL (VALUES
    ('location', (CASE WHEN p.week=w.week THEN p.week_city ELSE p.current_city END)::text),
    ('join',p.join_group::text)) g(tab,cohort)
  WHERE p.active AND g.cohort IS NOT NULL;

CREATE TABLE campaign_league_jobs (day date PRIMARY KEY, prepared boolean NOT NULL DEFAULT false, retry_after timestamptz);
CREATE TABLE campaign_league_group_jobs (
  day date NOT NULL REFERENCES campaign_league_jobs, final boolean NOT NULL, tab text NOT NULL, cohort text NOT NULL, retry_after timestamptz,
  PRIMARY KEY(day,final,tab,cohort)
);
-- One immutable checkpoint per eligible player and cutoff. Both daily and final
-- group tasks read the same pre-midnight image, even when progress has continued.
CREATE TABLE campaign_league_cutoff_players (
  day date NOT NULL, id text NOT NULL, join_group date, week_city bigint NOT NULL, current_city bigint NOT NULL,
  points bigint NOT NULL, reached_at timestamptz NOT NULL, PRIMARY KEY(day,id)
);
CREATE INDEX campaign_league_cutoff_location ON campaign_league_cutoff_players(day,week_city);
CREATE INDEX campaign_league_cutoff_next_city ON campaign_league_cutoff_players(day,current_city);
CREATE INDEX campaign_league_cutoff_join ON campaign_league_cutoff_players(day,join_group);
CREATE INDEX campaign_league_snapshot_expiry ON campaign_league_snapshots(final,day);

CREATE OR REPLACE FUNCTION advance_campaign_league(target date) RETURNS date LANGUAGE plpgsql AS $$
DECLARE current_day date;
BEGIN
  SELECT day INTO current_day FROM campaign_league_calendar;
  IF target<=current_day THEN RETURN current_day; END IF;
  -- Wait for accepted writes that entered before the cutoff. Only enqueue dates
  -- here. No player scan, Redis call or snapshot calculation holds this lock.
  SELECT day INTO current_day FROM campaign_league_calendar FOR UPDATE;
  IF target>current_day THEN
    INSERT INTO campaign_league_jobs(day)
      SELECT current_day+i FROM generate_series(1,target-current_day) i;
    UPDATE campaign_league_calendar SET day=target;
    RETURN target;
  END IF;
  RETURN current_day;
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
  INSERT INTO campaign_league_players AS stored(id,highest_level,current_city,week_city,join_group,active,points,reached_at,week,accepted_day)
    VALUES (NEW.id,level,city,city,campaign_join_group(NEW.created_at,window_days),true,0,accepted,entry_week,entry_day)
  ON CONFLICT(id) DO UPDATE SET
    week_city=CASE WHEN stored.week<entry_week THEN stored.current_city ELSE stored.week_city END,
    points=(CASE WHEN stored.week<entry_week THEN 0 ELSE stored.points END)+greatest(0,level-stored.highest_level),
    reached_at=CASE WHEN level>stored.highest_level THEN accepted WHEN stored.week<entry_week THEN entry_week::timestamp AT TIME ZONE 'UTC' ELSE stored.reached_at END,
    current_city=city,highest_level=greatest(level,stored.highest_level),active=true,week=entry_week,accepted_day=entry_day;
  RETURN NULL;
END $$;

CREATE FUNCTION campaign_league_cutoff_state(cutoff date)
RETURNS SETOF campaign_league_weeks LANGUAGE sql STABLE AS $$
  SELECT * FROM campaign_league_weeks
    WHERE active AND since_day<cutoff AND (through_day IS NULL OR through_day>=cutoff)
  UNION ALL
  SELECT * FROM campaign_league_day_history WHERE active AND since_day<cutoff AND through_day>=cutoff
$$;

CREATE FUNCTION campaign_league_final_pending(cutoff date, selected_tab text, player text)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT (cutoff>(SELECT day FROM campaign_league_calendar)
      OR EXISTS(SELECT 1 FROM campaign_league_jobs WHERE day=cutoff))
    AND EXISTS(SELECT 1 FROM campaign_league_cutoff_state(cutoff) s WHERE s.id=player
      AND (selected_tab='location' OR s.join_group IS NOT NULL))
    AND NOT EXISTS(SELECT 1 FROM campaign_league_snapshots
      WHERE day=cutoff AND final AND id=player AND tab=selected_tab)
$$;
CREATE INDEX campaign_league_weeks_player ON campaign_league_weeks(id,since_day);
CREATE INDEX campaign_league_history_player ON campaign_league_day_history(id,since_day);
