SET LOCAL lock_timeout = '2s';

-- Source metadata is audit text, independent of the source account's lifetime.
-- No new lookup path. History, retries and retention use the 0257 indexes.
ALTER TABLE player_data_actions
  ADD COLUMN copy_from text,
  ADD COLUMN copy_revision integer;
