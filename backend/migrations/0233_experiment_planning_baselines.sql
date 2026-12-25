-- Replay real control enrollments when a draft's goal has no published measurement yet.
CREATE TABLE experiment_planning_baselines (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id integer NOT NULL REFERENCES config_experiments ON DELETE CASCADE,
  goal text NOT NULL,
  from_hour integer NOT NULL,
  to_hour integer NOT NULL,
  cohort_start timestamptz NOT NULL,
  cohort_end timestamptz NOT NULL,
  cursor_time timestamptz,
  cursor_id text NOT NULL DEFAULT '',
  lease uuid UNIQUE,
  lease_until timestamptz,
  proposed_time timestamptz,
  proposed_id text,
  proposed_count integer,
  complete boolean NOT NULL DEFAULT false,
  moment jsonb,
  UNIQUE(source_id,goal,from_hour,to_hour,cohort_end)
);
