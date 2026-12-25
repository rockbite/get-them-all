CREATE TABLE event_sales (
  occurrence_id text PRIMARY KEY REFERENCES occurrences(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  checked_at timestamptz NOT NULL,
  products jsonb NOT NULL
);
