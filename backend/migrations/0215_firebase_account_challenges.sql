ALTER TABLE players ADD COLUMN firebase_methods text[] NOT NULL DEFAULT '{}';
UPDATE players SET firebase_methods=ARRAY[firebase_method] WHERE firebase_subject IS NOT NULL AND firebase_method IS NOT NULL;

-- Keep token hashes until Firebase expiry, including after a successful link or login.
CREATE TABLE firebase_account_challenges (
  id uuid PRIMARY KEY,
  proof_hash bytea NOT NULL UNIQUE,
  method text NOT NULL,
  link_player text REFERENCES players(id),
  preview_player text REFERENCES players(id),
  preview_revision integer,
  consumed boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  proof_expires_at timestamptz NOT NULL
);
CREATE INDEX firebase_account_challenges_expiry ON firebase_account_challenges(proof_expires_at);
