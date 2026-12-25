CREATE TABLE sword_delivery_totals (
  occurrence_id text PRIMARY KEY REFERENCES occurrences(id) ON DELETE CASCADE,
  sent bigint NOT NULL,
  cleaned bigint NOT NULL CHECK (cleaned BETWEEN 0 AND sent)
);

CREATE FUNCTION count_sword_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO sword_delivery_totals(occurrence_id, sent, cleaned)
    VALUES (NEW.occurrence_id, 1, NEW.cleaned::int)
    ON CONFLICT (occurrence_id) DO UPDATE SET
      sent = sword_delivery_totals.sent + 1,
      cleaned = sword_delivery_totals.cleaned + EXCLUDED.cleaned;
  ELSIF NEW.cleaned AND NOT OLD.cleaned THEN
    UPDATE sword_delivery_totals SET cleaned = cleaned + 1 WHERE occurrence_id = NEW.occurrence_id;
  END IF;
  RETURN NULL;
END;
$$;

-- Installing the trigger takes a table write lock through commit, so the backfill
-- and subsequent live increments cover each delivery exactly once.
CREATE TRIGGER sword_delivery_count AFTER INSERT OR UPDATE OF cleaned ON event_poops
FOR EACH ROW EXECUTE FUNCTION count_sword_delivery();

INSERT INTO sword_delivery_totals(occurrence_id, sent, cleaned)
SELECT occurrence_id, count(*), count(*) FILTER (WHERE cleaned)
FROM event_poops GROUP BY occurrence_id;
