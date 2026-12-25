-- Append-only so operators can trace changes. A blank dashboard field clears that platform.
CREATE TABLE store_minimums (
  revision integer PRIMARY KEY,
  android text CHECK (android ~ '^[0-9]{1,9}[.][0-9]{1,3}[.][0-9]{1,3}$'),
  ios text CHECK (ios ~ '^[0-9]{1,9}[.][0-9]{1,3}[.][0-9]{1,3}$'),
  actor text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO store_minimums (revision, actor) VALUES (1, 'migration');
