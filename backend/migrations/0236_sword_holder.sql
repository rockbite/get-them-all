CREATE TABLE event_poops (
  request_id uuid NOT NULL,
  delivery_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  occurrence_id text NOT NULL,
  sender text NOT NULL,
  recipient text NOT NULL,
  sender_name text NOT NULL,
  sender_rank smallint NOT NULL CHECK (sender_rank BETWEEN 1 AND 3),
  ready_at timestamptz NOT NULL,
  cleaned boolean NOT NULL DEFAULT false,
  PRIMARY KEY (occurrence_id, sender, request_id),
  FOREIGN KEY (occurrence_id, sender) REFERENCES bucket_members ON DELETE CASCADE,
  FOREIGN KEY (occurrence_id, recipient) REFERENCES bucket_members ON DELETE CASCADE
);
CREATE INDEX event_poops_inbox ON event_poops(occurrence_id, recipient) WHERE NOT cleaned;
-- The sender's cooldown survives cleanup or deletion of their recipient.
ALTER TABLE bucket_members ADD COLUMN sword_ready_at timestamptz;
INSERT INTO remote_config(key,kind,value,groups,test,description,schema)
VALUES ('sword_holder','object','{"cooldownSeconds":3600,"targetRange":10}','[]',0,
  'Podium deliveries. Cooldown is fixed when sent. Target range counts places strictly below the sender in the same event group.',
  '{"type":"object","properties":{"cooldownSeconds":{"type":"integer","minimum":1,"maximum":31536000},"targetRange":{"type":"integer","minimum":1}},"required":["cooldownSeconds","targetRange"],"additionalProperties":false}')
ON CONFLICT (key) DO NOTHING;
