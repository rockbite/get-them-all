ALTER TABLE remote_config DROP CONSTRAINT remote_config_kind_check,
  ADD CHECK (kind IN ('flag', 'number', 'object', 'string'));
