-- Calendar sweeps run every second; keep completed history out of due scans.
CREATE INDEX occurrences_scheduled_due ON occurrences(starts_at) WHERE state='scheduled';
CREATE INDEX occurrences_closing_due ON occurrences(state,ends_at) WHERE state IN ('active','ended');
CREATE INDEX occurrences_visible_end ON occurrences(ends_at) WHERE state NOT IN ('draft','cancelled');

-- Every content request checks that this immutable version is pinned to an allowed event.
CREATE INDEX occurrences_skin_content ON occurrences(skin_id,skin_version,ends_at)
  WHERE state NOT IN ('draft','cancelled');
CREATE INDEX occurrences_balance_content ON occurrences(balance_id,balance_version,ends_at)
  WHERE state NOT IN ('draft','cancelled');
CREATE INDEX occurrences_reward_content ON occurrences(reward_pack_id,reward_pack_version,ends_at)
  WHERE state NOT IN ('draft','cancelled');

CREATE INDEX weekly_series_due ON weekly_series(next_start,source_id) WHERE NOT paused;

-- Existing composite primary keys do not start with player_id on these tables.
CREATE INDEX remote_config_members_player ON remote_config_members(player_id);
CREATE INDEX legacy_ticket_operations_player ON legacy_ticket_operations(player_id) WHERE player_id IS NOT NULL;
