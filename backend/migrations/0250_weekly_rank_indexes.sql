-- Immutable messages avoid a shared group counter on the progress write path.
-- Consumers acknowledge exact IDs; sequence allocation order is not commit order.
CREATE TABLE campaign_weekly_rank_outbox (
  message bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  week date NOT NULL, tab text NOT NULL, cohort text NOT NULL, player_id text NOT NULL
);
CREATE INDEX campaign_weekly_rank_messages ON campaign_weekly_rank_outbox(week,tab,cohort,message);
CREATE TABLE campaign_weekly_rank_indexes (
  week date NOT NULL, tab text NOT NULL, cohort text NOT NULL, version uuid NOT NULL,
  PRIMARY KEY(week,tab,cohort)
);

CREATE FUNCTION enqueue_campaign_weekly_rank() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  period date;
  before_city text; before_join text;
  after_city text; after_join text;
  player_id text;
BEGIN
  IF TG_OP='DELETE' THEN
    -- The preceding campaign_league_keep_state AFTER trigger records the effective
    -- deletion day under the calendar fence, including a transaction crossing Monday.
    SELECT campaign_league_week(through_day) INTO STRICT period FROM campaign_league_weeks
      WHERE week=OLD.week AND id=OLD.id;
    player_id := OLD.id;
  ELSE
    period := NEW.week;
    player_id := NEW.id;
    IF NEW.active THEN
      after_city := NEW.week_city::text;
      after_join := NEW.join_group::text;
    END IF;
  END IF;
  IF TG_OP<>'INSERT' AND OLD.active THEN
    before_city := CASE WHEN OLD.week=period THEN OLD.week_city ELSE OLD.current_city END::text;
    before_join := OLD.join_group::text;
  END IF;
  INSERT INTO campaign_weekly_rank_outbox(week,tab,cohort,player_id)
    SELECT DISTINCT period,v.tab,v.cohort,player_id
    FROM (VALUES ('location',before_city),('join',before_join),
                 ('location',after_city),('join',after_join)) AS v(tab,cohort)
    WHERE v.cohort IS NOT NULL;
  RETURN NULL;
END $$;

CREATE TRIGGER campaign_weekly_rank_change AFTER INSERT OR UPDATE OR DELETE ON campaign_league_players
FOR EACH ROW EXECUTE FUNCTION enqueue_campaign_weekly_rank();

-- Ascending byte order matches points DESC, UTC microseconds ASC, ID COLLATE "C".
-- All ranks use the full PostgreSQL bigint value; Redis numeric scores are always zero.
CREATE FUNCTION campaign_weekly_member(points bigint, reached timestamptz, player_id text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT lpad((9223372036854775807::bigint-points)::text,19,'0') ||
         to_char(reached AT TIME ZONE 'UTC','YYYYMMDDHH24MISSUS') || player_id
$$;
