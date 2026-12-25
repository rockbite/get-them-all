CREATE TABLE occurrence_playable_skins (
  occurrence_id text NOT NULL REFERENCES occurrences(id) ON DELETE CASCADE,
  skin_version integer NOT NULL,
  skin_id text NOT NULL,
  kind text NOT NULL DEFAULT 'skin' CHECK (kind='skin'),
  min_catalog integer NOT NULL CHECK (min_catalog > 0),
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (occurrence_id, skin_version),
  FOREIGN KEY (kind, skin_id, skin_version) REFERENCES content_versions(kind,id,version)
);
CREATE UNIQUE INDEX occurrence_playable_catalog ON occurrence_playable_skins(occurrence_id,min_catalog) WHERE enabled;
CREATE INDEX occurrence_playable_content ON occurrence_playable_skins(skin_id,skin_version);

ALTER TABLE bucket_members ADD COLUMN played_skin_version integer,
  ADD FOREIGN KEY (occurrence_id,played_skin_version)
    REFERENCES occurrence_playable_skins(occurrence_id,skin_version);
