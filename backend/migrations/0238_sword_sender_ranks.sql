ALTER TABLE event_poops DROP CONSTRAINT event_poops_sender_rank_check,
  ALTER COLUMN sender_rank TYPE integer,
  ADD CHECK (sender_rank >= 1);
INSERT INTO remote_config(key,kind,value,groups,test,description,schema)
VALUES('sword_holder_sender_ranks','number','3','[]',0,
  'How many top-ranked members per event group hold the sword. Ranks below third send the small pile. Target reach and cooldown are set in sword_holder.',
  '{"type":"integer","minimum":1}')
ON CONFLICT(key) DO NOTHING;
