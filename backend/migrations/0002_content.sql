CREATE TABLE content_versions (
  kind         text NOT NULL CHECK (kind IN ('skin', 'balance', 'reward-pack')),
  id           text NOT NULL CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  version      integer NOT NULL CHECK (version >= 1),
  body         bytea NOT NULL,                    -- the exact bytes of the published file
  body_gzip    bytea NOT NULL,                    -- the same bytes, gzipped once by the sync
  sha256       text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes        integer NOT NULL,
  published_at timestamptz NOT NULL,              -- publishedAt from the ledger
  synced_at    timestamptz NOT NULL,
  PRIMARY KEY (kind, id, version)
);

-- A skin's images: header.webp and icon.webp today.
CREATE TABLE content_assets (
  skin_kind    text NOT NULL DEFAULT 'skin' CHECK (skin_kind = 'skin'),
  skin_id      text NOT NULL,
  skin_version integer NOT NULL,
  file         text NOT NULL CHECK (file ~ '^[a-z0-9][a-z0-9-]*\.webp$'),
  body         bytea NOT NULL,
  sha256       text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes        integer NOT NULL,
  PRIMARY KEY (skin_id, skin_version, file),
  FOREIGN KEY (skin_kind, skin_id, skin_version) REFERENCES content_versions (kind, id, version)
);

CREATE FUNCTION published_content_is_immutable() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN RAISE EXCEPTION 'Published content cannot be changed or removed'; END $$;
CREATE TRIGGER content_versions_immutable BEFORE UPDATE OR DELETE ON content_versions
  FOR EACH ROW EXECUTE FUNCTION published_content_is_immutable();
CREATE TRIGGER content_assets_immutable BEFORE UPDATE OR DELETE ON content_assets
  FOR EACH ROW EXECUTE FUNCTION published_content_is_immutable();
