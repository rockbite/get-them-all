SET LOCAL lock_timeout = '1s';

CREATE TABLE player_bans (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id text NOT NULL REFERENCES players(id),
  scope text NOT NULL CHECK (scope IN ('online','gameplay')),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  operator text NOT NULL,
  started_at timestamptz NOT NULL,
  expires_at timestamptz,
  ended_at timestamptz,
  legacy boolean NOT NULL DEFAULT false,
  reconciled boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1,
  CHECK (expires_at IS NULL OR expires_at > started_at)
);
CREATE UNIQUE INDEX player_bans_open ON player_bans(player_id) WHERE ended_at IS NULL;
CREATE INDEX player_bans_due ON player_bans(expires_at,id) WHERE ended_at IS NULL AND expires_at IS NOT NULL;

CREATE TABLE player_moderation_actions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id text NOT NULL REFERENCES players(id),
  ban_id bigint NOT NULL REFERENCES player_bans(id),
  at timestamptz NOT NULL,
  actor text NOT NULL,
  action text NOT NULL,
  reason text NOT NULL,
  before_state jsonb,
  after_state jsonb,
  affected jsonb NOT NULL,
  request_id uuid,
  UNIQUE (player_id,request_id)
);
CREATE INDEX player_moderation_history ON player_moderation_actions(player_id,at DESC,id DESC);
CREATE FUNCTION immutable_moderation_action() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Moderation history is append-only';
END $$;
CREATE TRIGGER preserve_moderation_history BEFORE UPDATE OR DELETE ON player_moderation_actions
FOR EACH ROW EXECUTE FUNCTION immutable_moderation_action();

-- Never publish support actions into the cheat-detection exclusion stream.
CREATE TABLE support_disqualifications (
  occurrence_id text NOT NULL REFERENCES occurrences(id),
  player_id text NOT NULL REFERENCES players(id),
  ban_id bigint NOT NULL REFERENCES player_bans(id),
  PRIMARY KEY (occurrence_id,player_id)
);
CREATE TABLE campaign_moderation_epoch (
  singleton boolean PRIMARY KEY CHECK(singleton),
  generation bigint NOT NULL,
  preview_key uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO campaign_moderation_epoch(singleton,generation) VALUES(true,0);

ALTER TABLE awards ADD COLUMN cancelled_at timestamptz;
ALTER TABLE players ADD COLUMN removed_campaign_score bigint;
-- Runs after rank_campaign_backup. Both direct reports and old saves must
-- improve the removed score before they can enter either ranking index.
CREATE FUNCTION suppress_removed_score() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.removed_campaign_score IS NOT NULL THEN
    IF NEW.campaign_score > NEW.removed_campaign_score AND NOT NEW.blocked THEN
      NEW.removed_campaign_score := NULL;
    ELSE
      NEW.campaign_score := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER suppress_removed_score BEFORE UPDATE OF campaign_score,backup,blocked ON players
FOR EACH ROW EXECUTE FUNCTION suppress_removed_score();

-- During a rolling deploy an old replica still writes only players.blocked.
-- It holds the same player lock as moderation. New actions open the ban before
-- setting blocked and close it before clearing blocked, so they pass through.
CREATE FUNCTION guard_legacy_access() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  active player_bans%ROWTYPE;
  ended player_bans%ROWTYPE;
BEGIN
  SELECT * INTO active FROM player_bans WHERE player_id=NEW.id AND ended_at IS NULL;
  IF NEW.blocked AND active.id IS NULL THEN
    -- A stale Block must not undo a moderator's release or an expiry.
    IF EXISTS (SELECT FROM player_moderation_actions WHERE player_id=NEW.id
               AND action IN ('release','expiry')) THEN
      RETURN NULL;
    END IF;
    INSERT INTO player_bans(player_id,scope,reason,operator,started_at,legacy,reconciled)
    VALUES(NEW.id,'online','Online access restricted. Please contact support.','legacy',clock_timestamp(),true,false);
  ELSIF NOT NEW.blocked AND active.id IS NOT NULL THEN
    IF NOT active.legacy OR active.revision <> 1 THEN
      RETURN NULL;
    END IF;
    UPDATE player_bans SET ended_at=clock_timestamp(),revision=revision+1
    WHERE id=active.id RETURNING * INTO ended;
    INSERT INTO player_moderation_actions(player_id,ban_id,at,actor,action,reason,before_state,after_state,affected)
    VALUES(NEW.id,active.id,ended.ended_at,'legacy','legacy unblock','Access restored by an older server.',
           to_jsonb(active),to_jsonb(ended),'{}');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_legacy_access BEFORE UPDATE OF blocked ON players
FOR EACH ROW WHEN (NEW.deleted_at IS NULL AND OLD.blocked IS DISTINCT FROM NEW.blocked)
EXECUTE FUNCTION guard_legacy_access();
