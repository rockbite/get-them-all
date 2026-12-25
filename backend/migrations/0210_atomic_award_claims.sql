-- Older snapshots cannot overwrite inventory saved by an atomic award claim.
ALTER TABLE players ADD COLUMN reward_revision integer NOT NULL DEFAULT 0;
CREATE TABLE award_claim_receipts (
  player_id text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  request_hash text NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY(player_id,request_id)
);
