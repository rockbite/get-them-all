ALTER TABLE config_experiments
  ADD COLUMN min_client_version text
  CHECK (min_client_version ~ '^[0-9]{1,9}[.][0-9]{1,3}[.][0-9]{1,3}$');
