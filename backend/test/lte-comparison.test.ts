import assert from 'node:assert/strict';
import test from 'node:test';
import type { LteRun } from '../src/admin/lteAnalytics';
import { compareLte } from '../src/admin/lteComparison';
import { lteAnalyticsPage } from '../src/admin/views/lteAnalytics';

const hour = 3_600_000;
const start = Date.parse('2026-12-05T18:55:00Z');
const end = start + 72 * hour;
const now = end + 12.5 * hour;
const tier = 'com.rockbite.getthemout.lte_offer_499';
const first = {
  hour: 1, eligible: 8, participants: 4, matched: 4, viewers: 2, payers: 1,
  ads: [{ key: 'event_balloon', count: 4, users: 2, usd: 0.10, unpriced: 0 }],
  iap: [{ key: tier, count: 1, users: 1, usd: 4.99, unpriced: 0 }],
};
const repeat = {
  hour: 12, eligible: 0, participants: 0, matched: 0, viewers: 0, payers: 0,
  ads: [{ key: 'event_blue_cash', count: 2, users: 1, usd: 0.04, unpriced: 0 }],
  iap: [{ key: tier, count: 1, users: 0, usd: 4.99, unpriced: 0 }],
};
const after = { ...first, hour: 13 };
const segment = { version: '0.1.22', geo: 'US', hours: [first, repeat, after], stages: [2, 3, 1, 2] };
const finished: LteRun = {
  id: 'occ-0001', title: 'Outbreak', start, end, checked: now, finalized: true, segments: [segment],
};
const live: LteRun = {
  id: 'occ-0002', title: 'Flood', start: end, end: end + 48 * hour, checked: now, finalized: false,
  segments: [{ ...segment, stages: [], hours: [first, repeat] }],
};
const page = (runs: LteRun[], query = '') =>
  lteAnalyticsPage(runs, new Date(now), 'csrf', new URLSearchParams(query), true);

test('the live cutoff counts complete hours from each start, while stages always use all final scores', () => {
  const runs = [live, finished];
  const full = compareLte(runs, now, new URLSearchParams());
  assert.deepEqual(full.bars.map(r => r.id), [finished.id]);
  assert.equal(full.bars[0]!.participants, 8);
  const elapsed = compareLte(runs, now, new URLSearchParams('mode=elapsed'));
  assert.equal(elapsed.hours, 12);
  assert.deepEqual(elapsed.bars.map(r => r.id), [finished.id, live.id]);
  assert.deepEqual(elapsed.bars.map(r => r.through), [start + 12 * hour, end + 12 * hour]);
  assert.deepEqual(elapsed.bars.map(r => r.participants), [4, 4]);
  assert.deepEqual(elapsed.stages.map(r => r.reach), [[8, 6, 3, 2]]);
  assert.deepEqual(elapsed.stages, full.stages);
});

test('conversion counts people once across transactions and placements, and revenue includes repeats', () => {
  const result = page([live, finished], 'mode=elapsed&rv=perViewer&iap=arppu');
  assert.match(result, /Estimated participation 50\.0%/);
  assert.match(result, /IAP conversion 25\.0% · 1 payer · 2 purchases/);
  assert.match(result, /ARPPU \$9\.98/);
  assert.match(result, /IAP ARPU \$2\.495/);
  assert.match(result, /Total LTE ARPU \$2\.530/);
  assert.match(result, /RV per participant 1\.50/);
  assert.match(result, /RV conversion 50\.0%/);
  assert.match(result, /RV per viewer 3\.00/);
  assert.match(result, /RV ARPU \$0\.035/);
  assert.match(result, /name="rv" value="perViewer"\s+checked/);
  assert.match(result, /name="iap" value="arppu"\s+checked/);
  assert.match(result, />By placement<\/h3>/);
  assert.match(result, /\$4\.99 tier/);
  assert.match(result, /href="\/admin\/occurrences\/occ-0001"/);
  assert.match(result, /data-reach="8,6,3,2"/);
  assert.doesNotMatch(result, /data-line="occ-0002"|interstitial/i);
});

test('version and country selections intersect, including across multiple builds and unknown devices', () => {
  const missing = { version: '', geo: '', hours: [
    { ...first, participants: 1, eligible: 1, matched: 0, viewers: 0, payers: 0, ads: [], iap: [] },
  ], stages: [1, 0, 0, 0] };
  const runs = [{ ...finished, segments: [
    segment, { ...segment, version: '0.2.1' }, { ...segment, geo: 'CA' }, missing,
  ] }];
  const report = compareLte(runs, now, new URLSearchParams('version=0.1.22&version=0.2.1&geo=US'));
  assert.equal(report.bars[0]!.participants, 16);
  assert.deepEqual(report.stages[0]!.reach, [16, 12, 6, 4]);
  assert.match(page(runs, 'geo=CA&version=0.2.1'), /No eligible players/);
  const result = page(runs, 'geo=unknown');
  assert.match(result, /Estimated participation 100.0%/);
  assert.match(result, /IAP conversion —/);
  assert.match(result, /Total LTE ARPU —/);
  assert.match(result, /No participants matched to analytics/);
  assert.doesNotMatch(result, /NaN|Infinity/);
});

test('partial data cannot extend a comparison and short events do not contribute partial windows', () => {
  const elapsed = new URLSearchParams('mode=elapsed&hours=36');
  const short = { ...finished, id: 'occ-0000', start: start - 24 * hour, end: start };
  const pending = { ...finished, id: 'occ-0003', checked: 0, segments: [] };
  const report = compareLte([finished, short, pending], now, elapsed);
  assert.equal(report.short, 1);
  assert.equal(report.pending, 1);
  assert.deepEqual(report.bars.map(r => r.id), [finished.id]);
  assert.equal(report.stages.length, 2);
  const delayed = { ...live, checked: live.start + 11.9 * hour };
  assert.equal(compareLte([delayed, finished], now, elapsed).hours, 11);
  assert.match(page([{ ...live, checked: live.start + hour / 2 }, finished], 'mode=elapsed'),
    /Waiting for the first complete hour/);
});
