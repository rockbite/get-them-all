CREATE TABLE balance_mutation_reviews (
  id text PRIMARY KEY,
  source text NOT NULL,
  metadata jsonb NOT NULL,
  artifact jsonb NOT NULL,
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE balance_mutation_versions (
  id text PRIMARY KEY,
  base_hash text NOT NULL,
  source text NOT NULL,
  metadata jsonb NOT NULL,
  artifact jsonb NOT NULL,
  actor text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE balance_mutation_artifacts (
  hash text PRIMARY KEY,
  base_hash text NOT NULL,
  artifact jsonb NOT NULL
);
ALTER TABLE config_experiments ADD COLUMN mutation_plans jsonb NOT NULL DEFAULT '{}';
INSERT INTO remote_config(key,kind,value,groups,test,description)
VALUES ('balance_mutations','object','{"versions":[]}','[]',0,
  'Ordered published mutation versions. Select them in Experiments. Applied on the next launch to compatible clients.');
CREATE FUNCTION immutable_balance_artifact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Published balance versions and artifacts are immutable'; END $$;
CREATE TRIGGER immutable_balance_version BEFORE UPDATE OR DELETE ON balance_mutation_versions
  FOR EACH ROW EXECUTE FUNCTION immutable_balance_artifact();
CREATE TRIGGER immutable_balance_plan BEFORE UPDATE OR DELETE ON balance_mutation_artifacts
  FOR EACH ROW EXECUTE FUNCTION immutable_balance_artifact();
