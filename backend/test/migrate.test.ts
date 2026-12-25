import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { readConfig } from '../src/config';
import { openDatabase } from '../src/platform/db';
import { migrate } from '../src/platform/migrate';

test('migration retries reset per file and stop at the tenth failure with the database error', { timeout: 30000 }, async t => {
  const url = new URL(readConfig(process.env).databaseUrl);
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  const base = openDatabase(url.href);
  await base.query('CREATE SCHEMA ' + schema);
  url.searchParams.set('options', '-c search_path=' + schema);
  const db = openDatabase(url.href, 1);
  t.after(async () => {
    await db.end();
    try {
      await base.query('DROP SCHEMA ' + schema + ' CASCADE');
    } finally {
      await base.end();
    }
  });

  // Sequences count failed attempts even when the migration's DDL rolls back.
  // Let an eleventh attempt succeed so an uncapped runner fails the test promptly.
  await db.query(`
    CREATE TABLE schema_migrations(name text PRIMARY KEY);
    CREATE SEQUENCE first_attempt;
    CREATE SEQUENCE second_attempt;
    CREATE FUNCTION fail_migration() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE n integer;
    BEGIN
      IF NEW.name = '0001_players.sql' THEN
        IF nextval('first_attempt') = 1 THEN
          RAISE EXCEPTION 'temporary deadlock' USING ERRCODE = '40P01';
        END IF;
      ELSIF NEW.name = '0002_content.sql' THEN
        n := nextval('second_attempt');
        IF n <= 10 THEN
          RAISE EXCEPTION 'lock timeout on attempt %', n USING ERRCODE = '55P03';
        END IF;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER inject_failure BEFORE INSERT ON schema_migrations
      FOR EACH ROW EXECUTE FUNCTION fail_migration();
  `);

  await assert.rejects(migrate(db), { code: '55P03', message: 'lock timeout on attempt 10' });
  const state = await db.query(`SELECT
    (SELECT last_value::int FROM first_attempt) AS first,
    (SELECT last_value::int FROM second_attempt) AS second,
    to_regclass('players') IS NOT NULL AS committed,
    to_regclass('content_versions') IS NULL AS rolled_back`);
  assert.deepEqual(state.rows[0], { first: 2, second: 10, committed: true, rolled_back: true });
  assert.deepEqual((await db.query('SELECT name FROM schema_migrations')).rows, [{ name: '0001_players.sql' }]);

  // A different SQLSTATE must fail on the first attempt, even after a previous retryable failure.
  await db.query(`
    CREATE OR REPLACE FUNCTION fail_migration() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'invalid migration %', nextval('second_attempt') USING ERRCODE = '23514';
    END $$;
  `);
  await assert.rejects(migrate(db), { code: '23514', message: 'invalid migration 11' });
  assert.equal((await db.query("SELECT to_regclass('content_versions') AS name")).rows[0].name, null);
});
