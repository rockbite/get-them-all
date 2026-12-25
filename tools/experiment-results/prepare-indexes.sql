-- Run using psql autocommit before migration 0223 on a busy database.
CREATE INDEX CONCURRENTLY IF NOT EXISTS config_enrollments_maturity ON config_enrollments(experiment_id,assigned_at,player_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS config_experiment_devices_identity ON config_experiment_devices(experiment_id,user_id,player_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS remote_config_members_maturity ON remote_config_members(key,test,first_seen_at,player_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS remote_config_members_identity ON remote_config_members(key,test,user_id,player_id);
