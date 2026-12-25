CREATE TABLE web_push_identity (
  singleton boolean PRIMARY KEY CHECK (singleton),
  public_key text NOT NULL,
  private_key text NOT NULL
);
CREATE TABLE reminder_devices (
  player_id text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  device uuid NOT NULL,
  revision bigint NOT NULL,
  subscription jsonb,
  jobs jsonb NOT NULL DEFAULT '[]',
  wake_at timestamptz,
  PRIMARY KEY(player_id, device)
);
CREATE INDEX reminders_due ON reminder_devices(wake_at) WHERE wake_at IS NOT NULL;
