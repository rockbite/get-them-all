CREATE TABLE awards (
  id            text PRIMARY KEY,
  occurrence_id text NOT NULL REFERENCES occurrences (id),
  player_id     text NOT NULL REFERENCES players (id),
  kind          text NOT NULL,
  stage         integer NOT NULL,        -- 1-based stage; 0 for the rank award
  place         integer,                 -- final place; rank award only
  reward_pack   text NOT NULL,           -- pinned "id@version"
  items         jsonb NOT NULL,          -- array of RewardItem, copied at vesting
  state         text NOT NULL,
  vested_at     timestamptz NOT NULL,
  expires_at    timestamptz NOT NULL,
  delivered_at  timestamptz,
  CONSTRAINT awards_slot  UNIQUE (occurrence_id, player_id, kind, stage),
  CONSTRAINT awards_shape CHECK ((kind = 'stage' AND stage >= 1 AND place IS NULL)
                              OR (kind = 'rank'  AND stage = 0  AND place IS NOT NULL AND place >= 1)),
  CONSTRAINT awards_state CHECK ((state = 'vested'    AND delivered_at IS NULL)
                              OR (state = 'delivered' AND delivered_at IS NOT NULL))
);
CREATE INDEX awards_by_player ON awards (player_id, expires_at);
