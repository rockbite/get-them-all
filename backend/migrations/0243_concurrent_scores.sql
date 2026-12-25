-- Additive preparation: existing scores, tie order and final places are untouched.
-- Old API writers can keep running until the concurrent scoring flag is enabled.
SET LOCAL lock_timeout = '5s';
-- Never queue behind gameplay transactions while holding the other table lock.
LOCK TABLE buckets, bucket_members IN ACCESS EXCLUSIVE MODE NOWAIT;
ALTER TABLE bucket_members ADD COLUMN score_updates bigint NOT NULL DEFAULT 0 CHECK (score_updates >= 0);

-- A sequence allocates tie order without holding a shared row until commit. Gaps
-- on rollback are intentional. It is NOT used as the cache freshness watermark.
CREATE SEQUENCE competition_score_order MAXVALUE 9007199254740991;
SELECT setval('competition_score_order', GREATEST(1,
  COALESCE((SELECT max(score_revision) FROM bucket_members), 0),
  COALESCE((SELECT max(revision) FROM buckets), 0)));
CREATE FUNCTION assign_competition_score_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.score_revision := nextval('competition_score_order');
  RETURN NEW;
END $$;
CREATE TRIGGER competition_score_order BEFORE INSERT OR UPDATE OF score_revision ON bucket_members
FOR EACH ROW EXECUTE FUNCTION assign_competition_score_order();

-- Count committed changes, not the highest sequence allocation: transactions
-- may commit in the opposite order. STABLE uses the caller's MVCC snapshot.
CREATE FUNCTION competition_revision(b buckets) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT b.revision + COALESCE(sum(m.score_updates), 0)::bigint
  FROM bucket_members m WHERE m.bucket_id=b.id
$$;

-- Deletion must not make the aggregate revision go backwards. Account deletion
-- already locks its buckets before deleting membership (including old APIs).
CREATE FUNCTION retain_competition_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.score_updates > 0 THEN
    UPDATE buckets SET revision=revision+OLD.score_updates WHERE id=OLD.bucket_id;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER retain_competition_revision BEFORE DELETE ON bucket_members
FOR EACH ROW EXECUTE FUNCTION retain_competition_revision();
