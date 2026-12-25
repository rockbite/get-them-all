-- The score's high digits are the one-based absolute campaign level.
CREATE FUNCTION campaign_rank_eligible(score bigint, profile jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(score >= 30000 AND profile @> '{"introduced":true}'::jsonb, false)
$$;

DROP INDEX players_campaign_rank;
CREATE INDEX players_campaign_rank ON players(campaign_score DESC, id COLLATE "C" DESC)
WHERE campaign_rank_eligible(campaign_score, public_profile) AND NOT blocked AND deleted_at IS NULL;

DROP TRIGGER campaign_rank_changed ON players;
CREATE TRIGGER campaign_rank_changed AFTER UPDATE ON players
FOR EACH ROW WHEN (
  (CASE WHEN NOT OLD.blocked AND OLD.deleted_at IS NULL AND campaign_rank_eligible(OLD.campaign_score, OLD.public_profile)
        THEN OLD.campaign_score END) IS DISTINCT FROM
  (CASE WHEN NOT NEW.blocked AND NEW.deleted_at IS NULL AND campaign_rank_eligible(NEW.campaign_score, NEW.public_profile)
        THEN NEW.campaign_score END)
) EXECUTE FUNCTION queue_campaign_rank();

DROP TRIGGER campaign_rank_added ON players;
CREATE TRIGGER campaign_rank_added AFTER INSERT ON players
FOR EACH ROW WHEN (NOT NEW.blocked AND NEW.deleted_at IS NULL AND campaign_rank_eligible(NEW.campaign_score, NEW.public_profile))
EXECUTE FUNCTION queue_campaign_rank();
