CREATE SEQUENCE event_rotation_seq;

CREATE TABLE event_rotations (
  id          text PRIMARY KEY CHECK (id ~ '^rot-[0-9]{4,}$'),
  name        text NOT NULL,
  entries     jsonb NOT NULL CHECK (jsonb_typeof(entries) = 'array' AND jsonb_array_length(entries) > 0),
  next_start  timestamptz NOT NULL,
  next_index  integer NOT NULL DEFAULT 0 CHECK (next_index >= 0),
  paused      boolean NOT NULL DEFAULT false,
  issue       text NOT NULL DEFAULT '',
  revision    integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);

CREATE INDEX event_rotations_due ON event_rotations(next_start, id) WHERE NOT paused;

ALTER TABLE occurrences ADD COLUMN rotation_id text REFERENCES event_rotations(id);
CREATE INDEX occurrences_rotation_id ON occurrences(rotation_id) WHERE rotation_id IS NOT NULL;
