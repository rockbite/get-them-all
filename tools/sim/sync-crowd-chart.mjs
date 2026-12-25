import { readFileSync, writeFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../../src/game/data/crowd-balance.json', import.meta.url), 'utf8'));
const chart = new URL('../../docs/eatventure-plan/crowd-progression-60-zones.html', import.meta.url);
const before = readFileSync(chart, 'utf8');
const tag = /(<script type="application\/json" id="campaign-tuning">)[^<]*(<\/script>)/;
if (!tag.test(before)) throw new Error('Chart is missing its offline campaign settings');
const counts = Array.from({length:config.levelsPerCity}, (_, index) =>
  JSON.parse(readFileSync(new URL(`../../src/game/data/levels/level-${index + 1}.json`, import.meta.url), 'utf8')).stations.length);
const venues = /(<script type="application\/json" id="venue-stations">)[^<]*(<\/script>)/;
if (!venues.test(before)) throw new Error('Chart is missing the station counts');
const after = before.replace(venues, (_, open, close) => open + JSON.stringify(counts) + close).replace(tag, (_, open, close) => open + JSON.stringify(config) + close);
if (process.argv.includes('--check')) {
  if (before !== after) throw new Error('Run node tools/sim/sync-crowd-chart.mjs to update the offline chart');
} else if (before !== after) writeFileSync(chart, after);
