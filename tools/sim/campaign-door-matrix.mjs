// Replay every requested venue with its actual shop maximum and an isolated save.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const { values } = parseArgs({ options: {
  city: { type: 'string' },
  level: { type: 'string' },
  warm: { type: 'string', default: '80' },
  seconds: { type: 'string', default: '50' },
  workers: { type: 'string', default: '4' },
} });
const balanceFile = new URL('../../src/game/data/crowd-balance.json', import.meta.url);
const { peakCity, levelsPerCity } = JSON.parse(readFileSync(balanceFile, 'utf8'));

function indices(value, limit) {
  if (value === undefined) return Array.from({ length: limit }, (_, i) => i + 1);
  const index = Number(value);
  assert(Number.isInteger(index) && index >= 1 && index <= limit, 'Index outside campaign range: ' + value);
  return [index];
}

const workers = Number(values.workers);
assert(Number.isSafeInteger(workers) && workers > 0, 'Worker count must be a positive integer');
const cases = indices(values.city, peakCity).flatMap(city =>
  indices(values.level, levelsPerCity).map(level => ({ city, level })));
const run = promisify(execFile);
const script = fileURLToPath(new URL('./campaign-play-audit.ts', import.meta.url));
const rows = new Array(cases.length);
let next = 0;

async function replay() {
  while (next < cases.length) {
    const index = next++;
    const { city, level } = cases[index];
    const { stdout } = await run(process.execPath, [
      '--import', 'tsx', script, '--city', String(city), '--level', String(level),
      '--wheel', 'max', '--occupancy', '--warm', values.warm, '--seconds', values.seconds,
    ]);
    const result = JSON.parse(stdout);
    const { gear, flywheel, motor, size, blade } = result.installed;
    rows[index] = [
      city, level, gear, flywheel, motor, size, blade, result.compartments,
      result.occupancy.radius, result.measuredRpm, result.warmupSeconds, result.windowSeconds,
      result.targetReleasesPerSecond, result.releasedPerSecond, result.paidPerSecond,
      result.unpaidAtStart, result.unpaidAtEnd, result.liveLimit, result.maxLive,
      result.occupancy.carryingHalfCoverage.mean,
    ];
  }
}

await Promise.all(Array.from({ length: Math.min(workers, cases.length) }, replay));
console.log('city,venue,gear,flywheel,motor,size,blade,compartments,radius_m,rpm,warmup_s,window_s,scheduled_per_s,released_per_s,paid_per_s,unpaid_start,unpaid_end,live_limit,max_live,carrying_half_fill');
for (const row of rows) console.log(row.join(','));
