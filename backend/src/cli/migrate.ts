import { openDatabase } from '../platform/db';
import { readConfig } from '../config';
import { migrate } from '../platform/migrate';
const db = openDatabase(readConfig(process.env).databaseUrl);
try {
  await migrate(db);
} finally {
  await db.end();
}
