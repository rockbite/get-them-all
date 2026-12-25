import { readConfig } from '../config';
import { createContent } from '../content/repo';
import { openDatabase } from '../platform/db';
import { calendarTransaction } from '../admin/occurrences';
import { configurePlayableSkin } from '../calendar/playableSkinDefaults';

const [occurrence, address, ...flags] = process.argv.slice(2);
const match = /^([a-z0-9-]+)@([1-9]\d*)$/.exec(address ?? '');
const futureRuns = flags.length === 1 && flags[0] === '--future-runs';
if (!/^occ-\d{4,}$/.test(occurrence) || !match || (flags.length && !futureRuns))
  throw Error('Usage: offer-playable-skin occ-NNNN skin-id@version [--future-runs]');
const skin = {id:match[1], version:Number(match[2])};
const config = readConfig(process.env);
const db = openDatabase(config.databaseUrl);
try {
  const content = await createContent(db, config.contentDir);
  const runs = await calendarTransaction({db}, tx => configurePlayableSkin(tx, content, occurrence, skin, futureRuns, new Date()));
  console.log(address, 'enabled for', runs.join(', '), futureRuns ? 'and future runs of ' + skin.id : '');
} finally { await db.end(); }
