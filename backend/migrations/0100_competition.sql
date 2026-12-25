CREATE TABLE buckets (
  id             text PRIMARY KEY,                    -- 'occ-0001/b-0001'
  occurrence_id  text NOT NULL REFERENCES occurrences (id),
  bucket_no      integer NOT NULL,                    -- 1-based, in creation order
  capacity       integer NOT NULL,                    -- BUCKET_CAPACITY (200) at creation
  member_count   integer NOT NULL DEFAULT 0,
  revision       bigint NOT NULL DEFAULT 0,           -- +1 on every join, accepted score and finalization
  created_at     timestamptz NOT NULL,
  finalized_at   timestamptz,
  CONSTRAINT buckets_no   UNIQUE (occurrence_id, bucket_no),
  CONSTRAINT buckets_fill CHECK (member_count >= 0 AND member_count <= capacity)
);

CREATE TABLE bucket_members (
  occurrence_id     text NOT NULL REFERENCES occurrences (id),
  player_id         text NOT NULL REFERENCES players (id),
  bucket_id         text NOT NULL REFERENCES buckets (id),
  slot_no           integer NOT NULL,                 -- join order inside the bucket, 1..capacity
  display_name      text NOT NULL,
  avatar_seed       integer NOT NULL,
  joined_at         timestamptz NOT NULL,
  score             text NOT NULL DEFAULT '0' CHECK (score ~ '^(0|[1-9][0-9]{0,199})$'),
  score_revision    bigint NOT NULL,                  -- bucket revision that set the current score
  score_accepted_at timestamptz,                      -- null until the first accepted report
  final_place       integer,                          -- null until the bucket is finalized
  PRIMARY KEY (occurrence_id, player_id),             -- one membership per player and occurrence
  CONSTRAINT bucket_members_slot  UNIQUE (bucket_id, slot_no),        -- also the "members of a bucket" index
  CONSTRAINT bucket_members_rev   UNIQUE (bucket_id, score_revision),
  CONSTRAINT bucket_members_place UNIQUE (bucket_id, final_place)
);
CREATE INDEX bucket_members_by_player ON bucket_members (player_id, joined_at DESC);
