-- psql fixture for a fresh, migrated local et4801 database only.
\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database() <> 'et4801' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
     OR EXISTS (SELECT FROM players WHERE id NOT LIKE 'p-qa%') THEN
    RAISE EXCEPTION 'Use the dedicated loopback et4801 database';
  END IF;
END $$;

-- Commit each batch independently. Re-running skips completed batches.
DO $$
DECLARE first_id integer;
BEGIN
  FOR first_id IN SELECT generate_series(1,1000000,10000) LOOP
    IF NOT EXISTS (SELECT FROM players WHERE id='p-qa'||lpad(first_id::text,7,'0')) THEN
      INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile)
      SELECT 'p-qa'||lpad(i::text,7,'0'),md5(i::text)::uuid,sha256(gen_random_uuid()::text::bytea),
        (ARRAY['web','ios','android'])[1+i%3],'0.2.1',timestamptz '2026-01-01 UTC'+i*interval '10 seconds',
        jsonb_build_object('name',CASE WHEN i=1 THEN 'River_Fox' WHEN i=2 THEN 'RiverXFox'
          WHEN i<=60 THEN 'Sailor '||i ELSE 'Old'||substr(md5(i::text),1,12) END,
          'avatar','pilot','introduced',true,'country','AM')
      FROM generate_series(first_id,first_id+9999) i;

      UPDATE players p SET public_profile=jsonb_set(public_profile,'{name}',to_jsonb(
        CASE WHEN i<=2 THEN 'Luna' WHEN i=3 THEN 'Li' WHEN i<=60 THEN 'Luna '||i
          WHEN i%100=0 THEN 'Brave Otter' ELSE 'Sky'||substr(md5((i+500)::text),1,12) END)),
        backup=CASE WHEN i%5<>0 THEN jsonb_build_object('version',1,'events','[]'::jsonb,
          'profile',public_profile,'campaign',jsonb_build_object('version',3,'run','{}'::jsonb,
          'location',i%15,'levelIndex',i%7)) END,
        backup_revision=CASE WHEN i%5<>0 THEN 1 ELSE 0 END,
        backup_time=CASE WHEN i%5<>0 THEN created_at+interval '1 day' END
      FROM generate_series(first_id,first_id+9999) i
      WHERE p.id='p-qa'||lpad(i::text,7,'0');
    END IF;
    COMMIT;
  END LOOP;
END $$;
UPDATE players SET firebase_subject='google:fictional4801',firebase_method='google',
  firebase_methods='{google,apple}' WHERE id='p-qa0000001';
INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile)
  VALUES('p-qadeleted',gen_random_uuid(),'','web','0.1.3',now(),'{"name":"Vanished4801","avatar":"pilot"}')
  ON CONFLICT DO NOTHING;
UPDATE players SET deleted_at=now(),public_profile=NULL WHERE id='p-qadeleted';
-- Simulate a named profile that predates the writer. The CLI must supply
-- only its current name, with an unknown start, on the subsequent backfill.
DO $$
BEGIN
  INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile)
    VALUES('p-qalegacy',gen_random_uuid(),'','android','0.1.11','2026-01-02 UTC',
      '{"name":"Harbor Finch","avatar":"medic","introduced":true}')
    ON CONFLICT DO NOTHING;
  IF FOUND THEN
    DELETE FROM player_nicknames WHERE player_id='p-qalegacy';
  END IF;
END $$;
ANALYZE players;
ANALYZE player_nicknames;
