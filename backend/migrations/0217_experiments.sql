-- Share the generation sequence with legacy key tests so installed clients can report either format.
CREATE TABLE config_experiments (
  id integer PRIMARY KEY DEFAULT nextval('remote_config_test_seq'),
  name text NOT NULL,
  new_players_only boolean NOT NULL,
  groups jsonb NOT NULL,
  baseline jsonb NOT NULL DEFAULT '{}',
  revision integer NOT NULL DEFAULT 1,
  actor text NOT NULL,
  started_at timestamptz,
  stopped_at timestamptz,
  CHECK (stopped_at IS NULL OR started_at IS NOT NULL)
);
CREATE INDEX config_experiments_running ON config_experiments(id)
  WHERE started_at IS NOT NULL AND stopped_at IS NULL;
CREATE TABLE config_experiment_keys (
  key text PRIMARY KEY REFERENCES remote_config(key),
  experiment_id integer NOT NULL REFERENCES config_experiments(id)
);
CREATE INDEX config_experiment_keys_owner ON config_experiment_keys(experiment_id);
CREATE TABLE config_enrollments (
  player_id text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  experiment_id integer NOT NULL REFERENCES config_experiments(id),
  group_name text NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, experiment_id)
);
CREATE INDEX config_enrollments_export ON config_enrollments(experiment_id,player_id);
CREATE INDEX config_enrollments_group ON config_enrollments(experiment_id,group_name);
CREATE TABLE config_experiment_devices (
  player_id text NOT NULL,
  experiment_id integer NOT NULL,
  user_id uuid NOT NULL,
  first_used_at timestamptz,
  PRIMARY KEY (player_id,experiment_id,user_id),
  FOREIGN KEY (player_id,experiment_id) REFERENCES config_enrollments ON DELETE CASCADE
);
CREATE INDEX config_experiment_devices_used ON config_experiment_devices(experiment_id,player_id)
  WHERE first_used_at IS NOT NULL;

CREATE TABLE config_catalog_version (singleton boolean PRIMARY KEY CHECK (singleton), revision bigint NOT NULL);
INSERT INTO config_catalog_version VALUES (true,1);
CREATE FUNCTION bump_config_catalog_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE config_catalog_version SET revision=revision+1;
  RETURN NULL;
END $$;
CREATE TRIGGER config_defaults_changed AFTER INSERT OR UPDATE OR DELETE ON remote_config
  FOR EACH STATEMENT EXECUTE FUNCTION bump_config_catalog_version();
CREATE TRIGGER config_experiment_changed AFTER INSERT OR UPDATE OR DELETE ON config_experiments
  FOR EACH STATEMENT EXECUTE FUNCTION bump_config_catalog_version();
