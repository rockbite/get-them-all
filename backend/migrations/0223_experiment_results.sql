-- Separate from the config catalog so analytics work never invalidates player delivery.
CREATE TABLE experiment_result_plans (
  experiment_id integer PRIMARY KEY,
  revision integer NOT NULL,
  goals text[] NOT NULL,
  hours integer NOT NULL,
  configured_at timestamptz NOT NULL,
  actor text NOT NULL
);
CREATE TABLE experiment_result_windows (
  experiment_id integer REFERENCES experiment_result_plans ON DELETE CASCADE,
  from_hour integer NOT NULL,
  to_hour integer NOT NULL,
  goals text[] NOT NULL,
  look integer NOT NULL DEFAULT 0,
  covered_until timestamptz,
  last_batch jsonb NOT NULL DEFAULT '[]',
  published jsonb NOT NULL DEFAULT '[]',
  pending jsonb NOT NULL DEFAULT '[]',
  cursor_id text NOT NULL DEFAULT '',
  cursor_time timestamptz,
  published_at timestamptz,
  proposed_counts integer[],
  proposed_id text,
  proposed_time timestamptz,
  proposed_end timestamptz,
  proposed_complete boolean,
  lease uuid UNIQUE,
  lease_until timestamptz,
  worked_at timestamptz,
  finished boolean NOT NULL DEFAULT false,
  PRIMARY KEY(experiment_id,from_hour,to_hour)
);
CREATE INDEX experiment_result_pending ON experiment_result_windows(worked_at) WHERE NOT finished;
CREATE INDEX IF NOT EXISTS config_enrollments_maturity ON config_enrollments(experiment_id,assigned_at,player_id);
CREATE INDEX IF NOT EXISTS config_experiment_devices_identity ON config_experiment_devices(experiment_id,user_id,player_id);

CREATE TABLE experiment_result_legacy (
  id integer PRIMARY KEY CHECK (id<0),
  legacy_key text NOT NULL,
  groups jsonb NOT NULL,
  started_at timestamptz,
  stopped_at timestamptz
);
CREATE VIEW experiment_result_sources AS
  SELECT id,groups,started_at,stopped_at,NULL::text AS legacy_key FROM config_experiments
  UNION ALL SELECT id,groups,coalesce(started_at,(SELECT min(first_seen_at) FROM remote_config_members
    WHERE key=l.legacy_key AND test=-l.id)),stopped_at,legacy_key FROM experiment_result_legacy l;
CREATE INDEX IF NOT EXISTS remote_config_members_maturity ON remote_config_members(key,test,first_seen_at,player_id);
CREATE INDEX IF NOT EXISTS remote_config_members_identity ON remote_config_members(key,test,user_id,player_id);
