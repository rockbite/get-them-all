import { contentBucket } from '../content/bucket';
import { readConfig } from '../config';
import { openDatabase } from '../platform/db';
import { syncContent } from '../content/sync';
const config = readConfig(process.env),
  db = openDatabase(config.databaseUrl);
const bucket = contentBucket(process.env);
try {
  await syncContent(db, config.contentDir, new Date(), bucket);
} finally {
  bucket?.close();
  await db.end();
}
