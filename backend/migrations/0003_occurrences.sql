CREATE SEQUENCE occurrence_seq;
CREATE TABLE occurrences (
  id                  text PRIMARY KEY CHECK (id ~ '^occ-[0-9]{4,}$'),
  state               text NOT NULL CHECK (state IN ('draft', 'scheduled', 'active', 'ended', 'finalized', 'cancelled')),
  revision            integer NOT NULL DEFAULT 1,
  starts_at           timestamptz NOT NULL,
  ends_at             timestamptz NOT NULL,
  skin_kind           text NOT NULL DEFAULT 'skin' CHECK (skin_kind = 'skin'),
  skin_id             text NOT NULL,
  skin_version        integer NOT NULL,
  balance_kind        text NOT NULL DEFAULT 'balance' CHECK (balance_kind = 'balance'),
  balance_id          text NOT NULL,
  balance_version     integer NOT NULL,
  reward_pack_kind    text NOT NULL DEFAULT 'reward-pack' CHECK (reward_pack_kind = 'reward-pack'),
  reward_pack_id      text NOT NULL,
  reward_pack_version integer NOT NULL,
  min_client_version  text CHECK (min_client_version ~ '^\d+\.\d{1,3}\.\d{1,3}$'),
  note                text NOT NULL DEFAULT '',
  activated_at        timestamptz,
  ended_at            timestamptz,
  finalized_at        timestamptz,
  finalize_attempts   integer NOT NULL DEFAULT 0,
  finalize_error      text,
  finalize_retry_at   timestamptz,
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL,
  CHECK (ends_at > starts_at),
  FOREIGN KEY (skin_kind, skin_id, skin_version) REFERENCES content_versions (kind, id, version),
  FOREIGN KEY (balance_kind, balance_id, balance_version) REFERENCES content_versions (kind, id, version),
  FOREIGN KEY (reward_pack_kind, reward_pack_id, reward_pack_version) REFERENCES content_versions (kind, id, version),
  -- D9: windows of scheduled, running and past occurrences never overlap.
  CONSTRAINT one_occurrence_at_a_time
    EXCLUDE USING gist (tstzrange(starts_at, ends_at, '[)') WITH &&)
    WHERE (state IN ('scheduled', 'active', 'ended', 'finalized'))
);

CREATE TABLE occurrence_revisions (
  occurrence_id       text NOT NULL REFERENCES occurrences (id),
  revision            integer NOT NULL,
  kind                text NOT NULL CHECK (kind IN ('create', 'edit', 'schedule', 'stop', 'cancel')),
  state               text NOT NULL,              -- the state after this revision
  starts_at           timestamptz NOT NULL,
  ends_at             timestamptz NOT NULL,
  skin_id             text NOT NULL,  skin_version integer NOT NULL,
  balance_id          text NOT NULL,  balance_version integer NOT NULL,
  reward_pack_id      text NOT NULL,  reward_pack_version integer NOT NULL,
  min_client_version  text,
  actor               text NOT NULL,              -- admin username, or 'seed'
  reason              text NOT NULL DEFAULT '',
  created_at          timestamptz NOT NULL,
  PRIMARY KEY (occurrence_id, revision)
);
