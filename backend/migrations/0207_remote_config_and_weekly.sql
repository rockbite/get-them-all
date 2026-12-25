CREATE SEQUENCE remote_config_test_seq AS integer;
CREATE SEQUENCE remote_config_revision_seq AS integer;
CREATE TABLE remote_config (
  key text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('flag','number')),
  value jsonb NOT NULL,
  groups jsonb NOT NULL,
  test integer NOT NULL,
  revision integer NOT NULL DEFAULT nextval('remote_config_revision_seq')
);
CREATE TABLE remote_config_history (
  revision integer PRIMARY KEY DEFAULT nextval('remote_config_revision_seq'),
  key text NOT NULL,
  actor text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  snapshot jsonb
);
CREATE TABLE remote_config_members (
  key text NOT NULL,
  test integer NOT NULL,
  player_id text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  group_name text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  first_used_at timestamptz,
  PRIMARY KEY (key,test,player_id,user_id)
);

CREATE TABLE weekly_series (
  source_id text PRIMARY KEY REFERENCES occurrences(id),
  template jsonb NOT NULL,
  next_start timestamptz NOT NULL,
  paused boolean NOT NULL DEFAULT false,
  issue text NOT NULL DEFAULT '',
  revision integer NOT NULL DEFAULT 1
);
ALTER TABLE occurrences ADD COLUMN weekly_source text REFERENCES weekly_series(source_id);
