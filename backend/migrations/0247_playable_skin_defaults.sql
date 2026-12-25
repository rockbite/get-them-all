CREATE TABLE playable_skin_defaults (
  skin_id text NOT NULL,
  min_catalog integer NOT NULL CHECK (min_catalog > 0),
  skin_version integer NOT NULL,
  kind text NOT NULL DEFAULT 'skin' CHECK (kind = 'skin'),
  PRIMARY KEY (skin_id, min_catalog),
  FOREIGN KEY (kind, skin_id, skin_version) REFERENCES content_versions(kind, id, version)
);
