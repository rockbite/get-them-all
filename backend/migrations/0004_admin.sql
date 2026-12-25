CREATE TABLE admin_users (
  username      text PRIMARY KEY CHECK (username ~ '^[a-z0-9._-]{3,32}$'),
  password_hash text NOT NULL,                    -- scrypt$N$r$p$salt$hash, from node:crypto
  disabled      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL
);
CREATE TABLE admin_sessions (
  token_hash  bytea PRIMARY KEY,                  -- SHA-256 of the cookie value
  username    text NOT NULL REFERENCES admin_users (username),
  csrf_token  text NOT NULL,
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL                -- 12 hours after creation
);

ALTER TABLE occurrence_revisions ADD COLUMN note text NOT NULL DEFAULT '';
