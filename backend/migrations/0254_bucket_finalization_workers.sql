-- Additive rollout: old finalizers continue to work with these columns present.
SET LOCAL lock_timeout = '5s';
ALTER TABLE buckets
  ADD COLUMN finalize_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN finalize_error text,
  ADD COLUMN finalize_retry_at timestamptz;

CREATE INDEX buckets_unfinished ON buckets (occurrence_id, bucket_no)
  WHERE finalized_at IS NULL;
