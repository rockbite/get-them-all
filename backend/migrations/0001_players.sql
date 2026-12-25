CREATE TABLE players (
  id              text PRIMARY KEY CHECK (id ~ '^p-[a-z0-9]{3,32}$'),
  installation_id uuid NOT NULL,
  secret_hash     bytea NOT NULL,                 -- SHA-256 of the 32 secret bytes
  platform        text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  client_version  text NOT NULL,                  -- at registration
  blocked         boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL
);
CREATE INDEX players_installation ON players (installation_id);
