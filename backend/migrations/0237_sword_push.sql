CREATE TABLE sword_push_devices (
  device uuid PRIMARY KEY,
  player_id text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  locale text NOT NULL
);
CREATE INDEX sword_push_owner ON sword_push_devices(player_id);
CREATE TABLE sword_push_jobs (
  delivery_id uuid NOT NULL REFERENCES event_poops(delivery_id) ON DELETE CASCADE,
  device uuid NOT NULL REFERENCES sword_push_devices(device) ON DELETE CASCADE,
  due_at timestamptz NOT NULL,
  PRIMARY KEY (delivery_id,device)
);
CREATE INDEX sword_push_due ON sword_push_jobs(due_at);
