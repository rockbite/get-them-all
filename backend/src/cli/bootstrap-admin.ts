import { bootstrapAdmin } from '../admin/bootstrap';
import { readConfig } from '../config';
import { openDatabase } from '../platform/db';

const [email, ...extra] = process.argv.slice(2);
if (!email || extra.length) throw Error('Usage: npm run admin:bootstrap -- <company-email>');
const config = readConfig(process.env);
const db = openDatabase(config.databaseUrl);
try {
  await bootstrapAdmin(db, config.googleDomain, email);
  console.log('First dashboard Admin assigned in ' + config.env + '.');
} finally {
  await db.end();
}
