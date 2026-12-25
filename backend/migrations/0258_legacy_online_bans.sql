SET LOCAL lock_timeout = '1s';
-- Do not scan players under the schema migration's exclusive lock. A worker
-- and first access reconcile the legacy board effects through the same path.
INSERT INTO player_bans(player_id,scope,reason,operator,started_at,legacy,reconciled)
SELECT id,'online','Online access restricted. Please contact support.','legacy',CURRENT_TIMESTAMP,true,false
FROM players WHERE blocked AND deleted_at IS NULL FOR NO KEY UPDATE
ON CONFLICT (player_id) WHERE ended_at IS NULL DO NOTHING;
CREATE INDEX player_bans_legacy ON player_bans(id) WHERE NOT reconciled AND ended_at IS NULL;
