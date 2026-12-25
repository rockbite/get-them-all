SET LOCAL lock_timeout = '2s';

-- Short-lived commands only. Text preserves the original command's digest ordering.
CREATE TABLE player_data_previews (
  id uuid PRIMARY KEY,
  player_id text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  command text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX player_preview_owner ON player_data_previews(player_id);
CREATE INDEX player_preview_cleanup ON player_data_previews(expires_at,id);
-- Small support log and short-lived, expiry-pruned sign-in challenges.
CREATE INDEX player_data_source ON player_data_actions(source_id) WHERE source_id IS NOT NULL;
CREATE INDEX firebase_link_owner ON firebase_account_challenges(link_player) WHERE link_player IS NOT NULL;
CREATE INDEX firebase_preview_owner ON firebase_account_challenges(preview_player) WHERE preview_player IS NOT NULL;

-- Applies to either deletion path and to older API replicas during deployment.
CREATE OR REPLACE FUNCTION erase_player_data_backups() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM player_data_previews WHERE player_id=NEW.id;
  DELETE FROM player_data_backups WHERE player_id=NEW.id;
  DELETE FROM player_data_actions WHERE player_id=NEW.id;
  DELETE FROM reminder_devices WHERE player_id=NEW.id;
  -- Keep the consumed proof digest until expiry to prevent token reuse.
  UPDATE firebase_account_challenges SET consumed=true, link_player=NULL, preview_player=NULL, preview_revision=NULL
    WHERE link_player=NEW.id OR preview_player=NEW.id;
  INSERT INTO player_data_actions(request_id,request_hash,actor,player_id,operation,reason,
    created_at,completed_at,before_revision,after_revision,result_ref)
    VALUES(gen_random_uuid(),'','player',encode(sha256(convert_to(NEW.id,'UTF8')),'hex'),'delete','Account deletion',
      NEW.deleted_at,NEW.deleted_at,OLD.backup_revision,OLD.backup_revision,'deleted');
  RETURN NEW;
END $$;
