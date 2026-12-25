// Executed in the isolated checkout created by run.py.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { BigNumber } from '../../../src/game-data/BigNumber';
import { levelForCity } from '../../../src/game/economy/Balance';
import { LevelRun } from '../../../src/game/economy/LevelRun';
import { doorHardCaps, doorUpgradeIds, type DoorLevels, type DoorUpgrade } from '../../../src/game/economy/types';
import { candidates, choosePath, distance, drives, hardwareKey, normalFailures, ratio,
  type Choice, type Floors, type Normal } from './search';
import { command, json, Measurements, pool, save } from './jobs';

interface Options extends Floors {
  target_percent: number; tolerance: number; radius: number; city?: number; level?: number;
  reference: 'capacity'|'traffic'; prices: 'keep'|'refit'; workers: number; seconds: number; warm: number; seed: number;
}
interface Book {prices: Record<DoorUpgrade,string[]>; cities: DoorLevels[][]}
interface Venue {
  city: number; level: number; base: DoorLevels; selected: boolean; choices: Choice[];
  baseline?: Normal; referenceRate?: string; normal?: Normal; chosen?: Choice;
}
const out = process.argv[2];
const bookPath = 'src/game/data/crowd-wheel-prices.json';
const planPath = 'tools/sim/campaign-door-plan.json';
const fit = 'tools/sim/crowd-pacing-wheel.ts', play = 'tools/sim/campaign-play-audit.ts';
const book = json<Book>(join(out,'baseline',bookPath));
const {options: o} = json<{options:Options}>(join(out,'baseline/run.json'));
const cache = new Measurements(join(out,'measurements'));
const reportPath = join(out,'summary.json');
const log = (message: string) => {
  console.log(message);
  appendFileSync(join(out,'run.log'), new Date().toISOString()+' '+message+'\n');
};
const selected = (city:number,level:number) => (!o.city || city === o.city) && (!o.level || level === o.level);
const venues: Venue[][] = book.cities.map((city,c) => city.map((base,v) => ({
  city:c+1, level:v+1, base, selected:selected(c+1,v+1), choices:[],
})));
const cases = venues.flat().filter(v => v.selected);
const logs = join(out,'checks');
mkdirSync(logs,{recursive:true});

const windows = new Map<string,number[]>();
for (const row of readFileSync('docs/eatventure-plan/campaign-door-replays.csv','utf8').trim().split('\n').slice(1)) {
  const [city,level,,,,,,,,,warm,seconds] = row.split(',');
  windows.set(city+'/'+level,[Number(warm),Number(seconds)]);
}
function normalArgs(v:Venue, wheel:string) {
  const [warm,seconds] = windows.get(v.city+'/'+v.level) ?? [0,0];
  return [play,'--city',String(v.city),'--level',String(v.level),'--wheel',wheel,'--occupancy',
    '--seed',String(o.seed),'--warm',String(o.warm ?? Math.max(80,warm)),'--seconds',String(o.seconds ?? Math.max(50,seconds))];
}
function wheelArg(d:DoorLevels) { return doorUpgradeIds.map(k=>d[k]).join(','); }
function compact(r:Normal) {
  return {installed:r.installed, scheduled:r.targetReleasesPerSecond, released:r.releasedPerSecond, paid:r.paidPerSecond,
    unpaidStart:r.unpaidAtStart, unpaidEnd:r.unpaidAtEnd, atLiveCap:r.samplesAtOrAboveLiveLimit,
    turns:r.occupancy.turns, fill:r.occupancy.carryingHalfCoverage.mean};
}

async function explore(v:Venue) {
  const {city,level,base} = v;
  const def = levelForCity(level-1,city);
  const run = new LevelRun(def,{stations:def.stations.map(()=>def.maxStationLevel),
    upgrades:def.upgrades.map(u=>u.id), door:base});
  const minimum: DoorLevels = {gear:0,flywheel:0,motor:1,size:0,blade:0};
  for (const q of def.quests ?? []) if (q.type === 'door') minimum[q.upgrade] = Math.max(minimum[q.upgrade],q.level);
  const maximum = {...doorHardCaps};
  if (o.prices === 'keep') for (const key of drives) maximum[key] = book.prices[key].length;
  const baseline = await cache.get<Normal>('normal',normalArgs(v,wheelArg(base)));
  assert.deepEqual(baseline.installed,base);
  v.baseline = baseline;
  const probe = async (d:DoorLevels) => {
    const result = await cache.get<{rate:number}>('feeder',['tools/sim/measure-packed-wheel.ts','--service',
      ...[d.motor,d.size,d.blade,run.motorMultiplierAt(d.motor),run.walkSpeed].map(String)]);
    assert(Number.isFinite(result.rate) && result.rate >= 0,'Invalid full-mouth measurement');
    return new BigNumber().set(result.rate).toSaveString();
  };
  const baselineRate = await probe(base);
  v.referenceRate = o.reference === 'capacity' ? baselineRate : baseline.releasedPerSecond;
  for (const d of candidates(base,minimum,maximum,o.radius)) {
    const rate = hardwareKey(d) === hardwareKey(base) ? baselineRate : await probe(d);
    const delta = (ratio(rate,v.referenceRate)-1)*100;
    v.choices.push({door:d, rate, delta, error:Math.abs(delta-o.target_percent), steps:distance(d,base)});
  }
}

async function solve(city:Venue[]) {
  for (const v of city) {
    if (!v.selected) v.choices = [{door:v.base,error:0,delta:0,steps:0,rate:'0'}];
  }
  for (;;) {
    const path = choosePath(city.map(v=>v.choices),o.tolerance);
    if (!path) return false;
    let feasible = true;
    for (const [i,c] of path.entries()) {
      const v = city[i];
      if (!v.selected) continue;
      const result = await cache.get<Normal>('normal',normalArgs(v,wheelArg(c.door)));
      assert.deepEqual(result.installed,c.door);
      c.rejected = normalFailures(result,v.baseline!,o);
      if (c.rejected.length) feasible = false;
      else { v.chosen = c; v.normal = result; }
    }
    if (feasible) return true;
    for (const v of city) { delete v.chosen; delete v.normal; }
  }
}

function venueReport(v:Venue) {
  return {city:v.city,level:v.level,base:v.base,referenceRate:v.referenceRate,
    baseline:v.baseline && compact(v.baseline),chosen:v.chosen,normal:v.normal && compact(v.normal),
    candidates:v.choices};
}

const review: {status:string; venues:number; failedCities:number[]; priceChanges:unknown[];
  verifiedWalletCities:number[]; verifiedShopEndpoints:number; purchaseComparisons:number; optionalRebuildsSkipped:number; changes:number; error?:string} = {
  status:'running',venues:cases.length,failedCities:[],priceChanges:[],verifiedWalletCities:[],verifiedShopEndpoints:0,purchaseComparisons:0,optionalRebuildsSkipped:0,changes:0};
async function main() {
  assert((o.city == null || Number.isInteger(o.city) && o.city>=1 && o.city<=venues.length) &&
    (o.level == null || Number.isInteger(o.level) && o.level>=1 && o.level<=venues[0].length),'Venue outside campaign');
  log('Measuring '+cases.length+' baseline venues and searching native motor, size and blade ranks.');
  // Workers are bounded across venues and simultaneous identical feeder requests share one result.
  let done = 0;
  await pool(cases,o.workers,async v=>{
    await explore(v);
    if (++done % 10 === 0 || done === cases.length) log('Measured '+done+'/'+cases.length+' venues');
  });
  const active = venues.filter(city=>city.some(v=>v.selected));
  const reports = join(out,'cities');
  mkdirSync(reports,{recursive:true});
  await pool(active,o.workers,async city=>{
    const passed = await solve(city);
    if (!passed) review.failedCities.push(city[0].city);
    save(join(reports,city[0].city+'.json'),city.filter(v=>v.selected).map(venueReport));
  });
  review.failedCities.sort((a,b)=>a-b);
  const columns = ['city','level','old_motor_size_blade','new_motor_size_blade','reference_per_s','supplied_per_s',
    'change_percent','normal_released_per_s','normal_paid_per_s','normal_fill','normal_live_cap_fraction','result'];
  const summaryRows = cases.map(v=>[v.city,v.level,hardwareKey(v.base),v.chosen && hardwareKey(v.chosen.door),
    v.referenceRate,v.chosen?.rate,v.chosen?.delta.toFixed(3),v.normal?.releasedPerSecond,v.normal?.paidPerSecond,
    v.normal?.occupancy.carryingHalfCoverage.mean,v.normal?.samplesAtOrAboveLiveLimit,v.chosen ? 'selected' : 'no city path']);
  writeFileSync(join(out,'venues.csv'),[columns,...summaryRows].map(row=>row.join(',')).join('\n')+'\n');
  review.changes = cases.filter(v=>v.chosen && v.chosen.steps>0).length;
  if (review.failedCities.length) throw Error('No acceptable monotone hardware path for cities '+review.failedCities.join(', ')+'. See cities/*.json');
  const cities = venues.map(city=>city.map(v=>v.chosen?.door ?? v.base));
  const fixed = o.prices === 'keep' ? '"fixedPrices":'+JSON.stringify(book.prices)+',' : '';
  writeFileSync(planPath,'{'+fixed+'"cities":[\n'+cities.map(c=>JSON.stringify(c)).join(',\n')+'\n]}\n');
  log('Baking the candidate shop and checking its reproducibility.');
  await command([fit,'--calibrate'],join(logs,'bake'));
  await command([fit,'--check'],join(logs,'book-check'));
  const candidate = json<Book>(bookPath);
  assert.deepEqual(candidate.cities,cities,'Baked caps differ from requested path');
  for (const key of doorUpgradeIds) {
    for (let i=0;i<Math.max(book.prices[key].length,candidate.prices[key].length);i++) {
      const before = book.prices[key][i], after = candidate.prices[key][i];
      if (before !== after) review.priceChanges.push({key,rank:i+1,before,after});
      if (o.prices === 'keep' && after !== undefined) assert.equal(before,after);
      if (after && i) assert(BigNumber.fromSaveString(after).compareTo(BigNumber.fromSaveString(candidate.prices[key][i-1])) > 0,
        'Non-increasing price for '+key+' '+(i+1));
    }
  }
  const signature = createHash('sha256').update(readFileSync(planPath)).update(readFileSync(bookPath)).digest('hex');
  const verified = join(logs,signature.slice(0,16));
  mkdirSync(verified,{recursive:true});
  async function verify(args:string[],name:string) {
    const path = join(verified,name);
    if (!existsSync(path)) await command(args,path);
    return path;
  }
  log('Replaying the baked shop maximum using normal station traffic.');
  await pool(cases,o.workers,async v=>{
    const path = await verify(normalArgs(v,'max'),'shop-'+v.city+'-'+v.level+'.json');
    const actual = json<Normal>(path);
    assert.deepEqual(actual.installed,v.chosen!.door);
    assert.deepEqual(normalFailures(actual,v.baseline!,o),[],'Baked shop failed at '+v.city+'/'+v.level);
    review.verifiedShopEndpoints++;
  });
  const checkpoints = join(verified,'purchase-states');
  mkdirSync(checkpoints,{recursive:true});
  const walletCities = o.prices === 'refit' ? venues : active;
  log('Checking both buyers and old maxed saves across '+walletCities.length+' cities.');
  await pool(walletCities,o.workers,async city=>{
    const c = city[0].city;
    if (o.prices === 'refit') await verify([fit,'--audit',String(c)],'debut-'+c+'.csv');
    const wallet = await verify(['tools/sim/door-suite/wallet.ts',String(c),join(out,'baseline',bookPath),checkpoints,o.prices],'wallet-'+c+'.jsonl');
    for (const row of readFileSync(wallet,'utf8').trim().split('\n')) review.optionalRebuildsSkipped += JSON.parse(row).skipped.length;
    review.verifiedWalletCities.push(c);
  });
  review.verifiedWalletCities.sort((a,b)=>a-b);
  const states = readdirSync(checkpoints).sort();
  const comparisons: {checkpoint:string; price:string; bought:number; input:string; before:ReturnType<typeof compact>; after:ReturnType<typeof compact>}[] = [];
  await pool(states,o.workers,async name=>{
    const input = join(checkpoints,name);
    const p = json<{city:number;level:number;key:DoorUpgrade;rank:number;price:string;bought:number;door:DoorLevels;after:DoorLevels}>(input);
    const args = normalArgs(venues[p.city-1][p.level-1],'purchase');
    args.push('--purchase', input);
    if (p.key==='gear' || p.key==='flywheel') args.push('--hand','.25');
    const before = json<Normal>(await verify(args,'before-'+name));
    args[args.indexOf('--wheel')+1] = wheelArg(p.after);
    const after = json<Normal>(await verify(args,'after-'+name));
    assert.deepEqual(before.installed,p.door);
    assert.deepEqual(after.installed,p.after);
    comparisons.push({checkpoint:name,price:p.price,bought:p.bought,input:args.includes('--hand')?'steady hand':'motor',
      before:compact(before),after:compact(after)});
  });
  save(join(out,'purchase-comparisons.json'),comparisons.sort((a,b)=>a.checkpoint.localeCompare(b.checkpoint)));
  review.purchaseComparisons = comparisons.length;
  review.status='verified';
  log('All requested endpoints, wallet checks and save round trips passed.');
}
try { await main(); }
catch (error) { review.status='failed'; review.error=String(error); log(review.error); process.exitCode=1; }
finally { save(reportPath,review); }
