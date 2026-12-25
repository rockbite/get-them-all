/** Fit wheel prices to station traffic and verify the charged prices against each venue’s competing purchases. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity, preCampaignLevels } from '../../src/game/economy/Balance';
import { crowdBalance } from '../../src/game/economy/CrowdProgression';
import { measuredDrives, measuredHardware, wheelService } from './wheel-service';
import { EvacuationEffects } from '../../src/game/economy/EvacuationEffects';
import { managerBonuses, readManagerProgress } from '../../src/game/managers/ManagerEconomy';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { doorUpgradeIds, doorHardCaps, type DoorLevels, type DoorUpgrade, type LevelDef } from '../../src/game/economy/types';
import type { WheelCity } from '../../src/game/economy/WheelPrices';
import { cityPriceMultiplier } from '../../src/game/economy/EconomicReference';
import { amount, emptyDoor, milestones, runBuyer, type BuyerState, type Policy, type WheelPolicy } from './crowd-pacing';
import { serviceCapacity } from './Hands';
import { doorSpeed } from '../../src/game/economy/DoorCapacity';
import settings from './crowd-pacing-settings.json';
import egress from './station-egress-rates.json';
import compactProbe from './compact-wheel-probes.json';

const fit = settings.wheel;
type Mode = 'motor' | 'hand';
const caps = (def: LevelDef) => Object.fromEntries(doorUpgradeIds.map(k => [k, def.door[k].length])) as DoorLevels;
const file = new URL('../../src/game/data/crowd-wheel-prices.json', import.meta.url);
const prices = (): WheelCity['prices'] => ({ gear: [], motor: [], size: [], blade: [], flywheel: [] });

const venueEffects = new Map<number, EvacuationEffects>();
function guaranteedManagers(def: LevelDef) {
  const campaign = def.campaign!;
  const completed = campaign.displayedCity === 1 ? campaign.levelIndex : preCampaignLevels.length;
  let effects = venueEffects.get(completed);
  if (!effects) {
    const bonuses = managerBonuses(readManagerProgress(undefined, completed));
    effects = new EvacuationEffects();
    effects.replaceManagers(bonuses.sources, bonuses.circleBonus);
    venueEffects.set(completed, effects);
  }
  return effects;
}

function maxRun(def: LevelDef) {
  return new LevelRun(def, { stations: def.stations.map(() => def.maxStationLevel),
    upgrades: def.upgrades.map(u => u.id), door: caps(def) }, guaranteedManagers(def));
}

function venueForFit(city: number, level: number) {
  const base = levelForCity(level, city);
  const door = {} as LevelDef['door'];
  for (const key of doorUpgradeIds) {
    // Price this venue independently of any previously baked price book.
    door[key] = Array.from({length: doorHardCaps[key]}, () => amount(1));
  }
  return { ...base, door };
}

function actualRun(s: BuyerState) {
  return new LevelRun(s.def, { stations: s.ranks, upgrades: [...s.shop], door: s.door }, guaranteedManagers(s.def));
}

// The station schedule and fares own generated income. Only physically served
// passengers contribute to a purchase's funding while the wheel is a bottleneck.
export function stationReceipts(run: LevelRun) {
  const generated = new BigNumber(), outletIncome = new BigNumber(), part = new BigNumber();
  const pace = run.def.upgrades.filter(u => u.walkSpeed && run.has(u.id)).length;
  const source = run.denseTraffic ? egress.venues : egress.individualPaths;
  const ceilings = source[run.def.campaign!.levelIndex][pace];
  let outlets = 0, largestWave = 0, peopleInTransit = 0;
  run.stationLevels.forEach((rank, i) => {
    const rate = run.walkersPerSecond(i);
    const released = Math.min(rate, ceilings[i]);
    outlets += released;
    peopleInTransit += released * run.walkerLifetime(i);
    largestWave = Math.max(largestWave, released * run.outingSeconds(i));
    const fare = run.stationValue(i);
    const scheduledIncome = run.emissionRateAt(i, rank, part).mul(fare);
    generated.add(scheduledIncome);
    if (released < rate) scheduledIncome.mul(released / rate);
    outletIncome.add(scheduledIncome);
  });
  // Stations hold completed loads when the venue reaches its live limit.
  // Use the clear-route lifetime so a backlog caused by the current door
  // cannot conceal the need for the next purchase.
  const control = fit.routeControls.find(c => c.venue === run.def.campaign!.levelIndex+1);
  if (control && run.denseTraffic && run.stationLevels.filter(n => n>0).length>1) {
    const clearLifetime = control.meanLive * control.window / control.released;
    peopleInTransit *= clearLifetime / control.referenceLifetime;
  }
  const dispatchShare = peopleInTransit > run.liveWalkerLimit ? run.liveWalkerLimit / peopleInTransit : 1;
  return {generated, outlets: outlets * dispatchShare, outletIncome: outletIncome.mul(dispatchShare), largestWave};
}

export function wheelReceipts(run: LevelRun, capacity: number) {
  const {generated, outlets, outletIncome} = stationReceipts(run);
  const fraction = outlets > 0 ? Math.min(1, capacity / outlets) : 0;
  return { generated, outlets, outletIncome, paid: amount(outletIncome).mul(fraction) };
}

function buyer(mode: Mode, offer: (s: BuyerState, r: LevelRun, bought: number, competing: BigNumber) =>
  ReturnType<WheelPolicy['offer']>): WheelPolicy {
  let current: LevelRun;
  return {
    revenue(s) {
      current = actualRun(s);
      const hand = mode === 'hand' || !s.door.motor ? fit.crankTurnsPerSecond : 0;
      return wheelReceipts(current, fittedCapacity(current, hand));
    },
    offer(s, bought, competing) { return offer(s, current, bought, competing); },
  };
}

// Convert a continuously supplied rate into a station-fed Airport rate.
// Interpolate between the observed radii for each blade profile, then
// between profiles. Smaller doors blend into the supplied-wheel measurements.
function interpolate(points: {at:number; value:number}[], at: number) {
  const i = points.findIndex(point => point.at >= at);
  if (i < 0) return points.at(-1)!.value;
  if (!i) return points[0].value;
  const a = points[i-1], b = points[i];
  return a.value + (b.value-a.value) * (at-a.at)/(b.at-a.at);
}

const airportProfiles = new Map<number, {at:number; value:number}[]>();
for (const sample of fit.airportApproach) {
  const door = {...emptyDoor(), ...sample, gear:1};
  const full = wheelService(door, 1.25, 1.15 ** 4).motor;
  const points = airportProfiles.get(sample.blade) ?? [];
  points.push({at:sample.size, value:Math.min(1, sample.paid / sample.seconds / full)});
  airportProfiles.set(sample.blade, points.sort((a,b) => a.at-b.at));
}
const airportScale = new Map<string, number>();
function airportRate(size: number, blade: number) {
  const key = size + '/' + blade;
  const cached = airportScale.get(key);
  if (cached !== undefined) return cached;
  const byBlade = [...airportProfiles].map(([at, points]) => ({at, value:interpolate(points,size)}))
    .sort((a,b) => a.at-b.at);
  const weight = Math.max(0, Math.min(1, (size - 6) / 4));
  const scale = 1 + weight * (interpolate(byBlade, blade) - 1);
  airportScale.set(key, scale);
  return scale;
}

/** The full-width feeder can overestimate what the station routes deliver
 * into the compartments. Apply an observed ceiling only at the matched venue,
 * walk pace, motor multiplier and hardware. This also captures held
 * departures at a full plaza, which do not appear in the unpaid queue.
 */
function motorAt(run: LevelRun, door: DoorLevels) {
  const boost = run.motorMultiplierAt(door.motor);
  const measured = wheelService(door, boost, run.walkSpeed).motor;
  const shaft = doorSpeed(door, 0, boost);
  const sameMotor = (motor: number) => Math.abs(doorSpeed({...door, motor}, 0, boost) - shaft) < 1e-9;
  if (run.def.campaign?.levelIndex === compactProbe.venue - 1 && boost === 1.25 && Math.abs(run.walkSpeed - 1.15**2) < 1e-9) {
    const control = compactProbe.samples.find(p => p.size === door.size && p.blade === door.blade && sameMotor(p.motor));
    if (control) {
      // When the venue is supply-limited the observation proves this load,
      // while the saturated controls measure a real service shortfall.
      const keptUp = Math.abs(control.released - compactProbe.arrivals) <= compactProbe.permittedDrift &&
        Math.abs(control.released - control.paid) <= compactProbe.permittedDrift;
      return Math.min(measured, (keptUp ? compactProbe.arrivals : control.paid) / compactProbe.seconds);
    }
  }
  for (const sample of fit.venueMotorLimits) {
    if (run.def.campaign?.levelIndex === sample.venue-1 && sameMotor(sample.motor)
        && door.size === sample.size && door.blade === sample.blade && boost === sample.boost
        && Math.abs(run.walkSpeed-sample.pace) < 1e-9) {
      return Math.min(measured, sample.paid / sample.seconds);
    }
  }
  return run.def.campaign?.levelIndex === 6 ? measured * airportRate(door.size, door.blade) : measured;
}

export function fittedCapacity(run: LevelRun, hand = 0) {
  if (!run.door.motor || !measuredHardware(run.door)) return serviceCapacity(run,hand);
  const service = wheelService(run.door,run.motorMultiplier,run.walkSpeed);
  const motor = motorAt(run,run.door);
  return hand ? service.assist * motor / service.motor : motor;
}

interface Purchase {
  city: number; venue: number; key: DoorUpgrade; rank: number; bought: number; reason: string;
  price: string; demand: number; wave: number; before: number; after: number; seconds: number;
}

const driveFamilies = ['motor','size','blade'] as const;
type DriveFamily = typeof driveFamilies[number];

type Drive = Pick<DoorLevels, DriveFamily>;
const driveId = (door: Drive) => driveFamilies.map(key => door[key]).join('/');
const driveRanks = (door: Drive) => door.motor + door.size + door.blade;
const stronger = (rate: number, previous: number) => rate > previous * 1.005;

/** Ranks carry forward. Avoid committing a city to a branch of the catalog
 * whose remaining single-rank improvements cannot serve its later stations. */
function futureCapacity(city: number) {
  const run = maxRun(venueForFit(city, preCampaignLevels.length - 1));
  const demand = stationReceipts(run).outlets;
  const limits = new Map<string, number>();
  const rates = new Map<string, number>();
  const drives = [...measuredDrives].sort((a, b) => driveRanks(b) - driveRanks(a));
  for (const drive of drives) {
    const rate = motorAt(run, {...run.door, ...drive});
    let limit = rate;
    for (const key of driveFamilies) {
      const next = driveId({...drive, [key]:drive[key]+1});
      if (limits.has(next) && (key === 'blade' || stronger(rates.get(next) ?? 0, rate))) {
        limit = Math.max(limit, limits.get(next)!);
      }
    }
    rates.set(driveId(drive), rate);
    limits.set(driveId(drive), Math.min(demand, limit));
  }
  return limits;
}

/** Search single purchases which increase measured throughput. Among paths to
 * the same terminal wheel, minimize the squared gaps in service between buys.
 * This avoids bringing a large motor doubling forward when a later radius rank
 * could be the final, smaller improvement. Prices still use each actual state. */
function planDrive(def: LevelDef, carry: DoorLevels, future: Map<string, number>, floor: DoorLevels): DriveFamily[] {
  const run = new LevelRun(def, {stations:def.stations.map(()=>def.maxStationLevel),
    upgrades:def.upgrades.map(u=>u.id),door:carry},guaranteedManagers(def));
  const demand = stationReceipts(run).outlets;
  const target = demand * fit.motorReserve;
  const minimum = {...floor};
  for (const quest of def.quests ?? []) {
    if (quest.type === 'door') minimum[quest.upgrade] = Math.max(minimum[quest.upgrade],quest.level);
  }
  // A full-venue replay can prove that a smaller door works even when its
  // supplied-wheel capacity looks less attractive. Check radius first, then
  // the number of paid ranks. Do not discard a proven alternative silently.
  const compact = def.campaign!.levelIndex === compactProbe.venue-1 &&
    Math.abs(demand * compactProbe.seconds - compactProbe.arrivals) <= compactProbe.permittedDrift
    ? compactProbe.samples.filter(p => driveFamilies.every(k => p[k] >= minimum[k]) &&
        Math.abs(p.released - compactProbe.arrivals) <= compactProbe.permittedDrift &&
        Math.abs(p.released - p.paid) <= compactProbe.permittedDrift)
      .sort((a,b) => a.size - b.size || driveRanks(a) - driveRanks(b) || b.paid - a.paid)[0] : undefined;
  if (compact) {
    assert.equal(compact.size, minimum.size, 'Test a smaller legal radius in the full venue before setting this cap');
    for (let motor = minimum.motor; motor <= doorHardCaps.motor; motor++) {
      for (let blade = minimum.blade; blade <= doorHardCaps.blade && motor + blade + compact.size <= driveRanks(compact); blade++) {
        assert(compactProbe.samples.some(p => p.size === compact.size && p.motor === motor && p.blade === blade),
          'Unverified compact alternative: ' + [motor,compact.size,blade].join('/'));
      }
    }
  }
  const candidates = measuredDrives.map(d => ({...carry,...d}))
    .filter(d => driveFamilies.every(k => d[k] >= carry[k]) && measuredHardware(d,run.motorMultiplierAt(d.motor)))
    .sort((a,b) => driveRanks(a)-driveRanks(b));
  interface Path { rate: number; gap: number; prerequisites: number; steps: DriveFamily[] }
  const start: Path = {rate:carry.motor ? motorAt(run,carry) : 0, gap:0, prerequisites:0, steps:[]};
  const paths = new Map([[driveId(carry), start]]);
  let best: Path | undefined = (!compact || driveId(carry) === driveId(compact)) && carry.motor && driveFamilies.every(k=>carry[k]>=minimum[k]) ? start : undefined;
  let futureLimit = best ? future.get(driveId(carry)) ?? 0 : 0;
  for (const door of candidates) {
    if (driveId(door)===driveId(carry)) continue;
    const rate = motorAt(run,door);
    let path: Path | undefined;
    let lastProvenService = -1;
    for (const key of driveFamilies) {
      const previous = paths.get(driveId({...door,[key]:door[key]-1}));
      if (!previous) continue;
      const prerequisite = !stronger(rate, previous.rate);
      if (prerequisite && (key !== 'blade' || def.campaign!.levelIndex !== 6)) continue;
      const prerequisites = previous.prerequisites + Number(prerequisite);
      const gap = previous.gap + ((rate - previous.rate) / target) ** 2;
      const lastService = compact && driveId(door) === driveId(compact) ? previous.rate : 0;
      if (!path || prerequisites < path.prerequisites || (prerequisites === path.prerequisites &&
          (lastService > lastProvenService || (lastService === lastProvenService && gap < path.gap)))) {
        lastProvenService = lastService;
        path = {rate, gap, prerequisites, steps:[...previous.steps,key]};
      }
    }
    if (!path) continue;
    paths.set(driveId(door),path);
    if (!driveFamilies.every(k=>door[k]>=minimum[k])) continue;
    if (compact && driveId(door) !== driveId(compact)) continue;
    const limit = future.get(driveId(door)) ?? 0;
    const meetsDemand = rate >= demand;
    const bestMeetsDemand = best !== undefined && best.rate >= demand;
    let prefer = !best;
    if (best) {
      if (meetsDemand !== bestMeetsDemand) prefer = meetsDemand;
      else if (!meetsDemand) prefer = rate > best.rate;
      else if (limit !== futureLimit) prefer = limit > futureLimit;
      else if (path.prerequisites !== best.prerequisites) prefer = path.prerequisites < best.prerequisites;
      else prefer = Math.abs(rate - target) < Math.abs(best.rate - target);
    }
    if (prefer) {
      best = path;
      futureLimit = limit;
    }
  }
  assert(best, 'Missing measured purchase path for '+def.id+' '+(compact ? driveId(compact) : ''));
  return best.steps;
}

function fitCity(city: number, report?: (p: Purchase) => void) {
  const result = { caps: [] as number[][], venues: [] as WheelCity['prices'][] };
  let minimum = emptyDoor();
  const future = futureCapacity(city);
  for (const [v] of preCampaignLevels.entries()) {
    const def = venueForFit(city,v);
    const handSchedule = city === 1 && v === 0 ? fit.firstVenueHandUpgrades : undefined;
    const carry = emptyDoor(), priceBook = prices();
    const path = planDrive(def,carry,future,minimum);
    const carriedSteps = 0;
    const high = amount(0);
    let lastBought = -1;
    const planned: Purchase[] = [];
    const policy = buyer('motor', (state, run, bought, competing) => {
      // A price under a previously affordable competing purchase would have
      // sold earlier. Wait for a genuinely new saving window and new traffic.
      const previous = amount(high);
      if (competing.compareTo(high)>0) high.set(competing);
      if (bought===lastBought || competing.compareTo(previous)<=0) return;
      const {outlets, largestWave} = stationReceipts(run);
      const door = state.door;
      const scheduled = handSchedule && (['gear', 'flywheel'] as const).find(
        family => handSchedule[family][door[family]] === bought);
      let key: DoorUpgrade | undefined, reason = '', before = 0, after = 0;
      if (!door.gear) { key='gear'; reason='first crank'; }
      else if (!door.motor) { key='motor'; reason='first motor'; }
      else if (scheduled) { key=scheduled; reason='hand-play pacing'; }
      else {
        const service = wheelService(door,run.motorMultiplier,run.walkSpeed);
        const motor = motorAt(run,door);
        const target = outlets*fit.motorReserve;
        if (target > motor) {
          before=motor;
          after=before;
          const stepIndex = driveRanks(door) - carriedSteps;
          const step = path[stepIndex];
          if (step && run.doorOffered(step)) {
            const next = {...door,[step]:door[step]+1};
            const capacity = motorAt(run,next);
            if (stronger(capacity, before) && (before < outlets || (v+1 !== compactProbe.venue && Math.abs(capacity-target) < target-before))) {
              key=step; after=capacity; reason='motor load';
            } else if (v === 6 && step === 'blade' && before < outlets && stepIndex+1 < path.length) {
              key=step; after=capacity; reason='blade prerequisite';
            }
          }
        }
        if (!key && !handSchedule) {
          // A late vehicle arriving alongside its next batch adds one wave
          // on top of ongoing production. Sell hand assistance when it can
          // retire more of that extra wave during one short crank and coast.
          const spare = (motor-outlets)*(fit.assistSeconds+fit.coastSeconds);
          const approachShare = motor / service.motor;
          before=spare + service.extra * approachShare;
          if (before>=largestWave) return;
          after=before;
          for (const family of ['gear','flywheel'] as const) {
            if (door[family]>=doorHardCaps[family]) continue;
            const next={...door,[family]:door[family]+1};
            const cleared=spare + wheelService(next,run.motorMultiplier,run.walkSpeed).extra * approachShare;
            if (cleared >= largestWave && cleared >= before + 1 && cleared > after) { key=family; after=cleared; reason='burst recovery'; }
          }
        }
      }
      if (!key || !run.doorOffered(key)) return;
      const rank=door[key]+1;
      let price=amount(competing).mul(fit.competingPriceShare).round();
      if (price.compareTo(previous)<=0 || competing.lessThen(price)) price=amount(competing).floor();
      if (!v && key==='gear' && rank===1) {
        price=BigNumber.fromSaveString(fit.tutorialGearPrice).mul(cityPriceMultiplier(city));
      } else if (price.compareTo(previous)<=0 || competing.lessThen(price)) return;
      if (rank>carry[key]+1) {
        const floor=BigNumber.fromSaveString(priceBook[key][rank-2]).mul(fit.minimumSuccessivePriceFactor).ceil();
        if (price.lessThen(floor)) price=floor;
        if (competing.lessThen(price)) return;
      }
      assert.equal(priceBook[key].length+1,rank);
      priceBook[key].push(price.toSaveString());
      planned.push({city,venue:v+1,key,rank,bought,reason,price:price.toSaveString(),demand:outlets,
        wave:largestWave,before,after,seconds:0});
      lastBought=bought;
      return {key,price};
    });
    const trace=runBuyer(v,{city,definition:def,carried:carry,wheel:policy});
    const installed=trace.at(-1)!.door;
    if (handSchedule) {
      for (const family of ['gear', 'flywheel'] as const) {
        assert.deepEqual(planned.filter(p => p.key === family).map(p => p.bought), handSchedule[family],
          'Opening ' + family + ' ranks need distinct, affordable purchase windows');
      }
    }
    result.caps.push(doorUpgradeIds.map(k=>installed[k]));
    result.venues.push(priceBook);
    minimum = installed;
    for (const quest of def.quests ?? []) {
      if (quest.type==='door') assert(installed[quest.upgrade]>=quest.level,'Unreachable quest '+def.id+'/'+quest.id);
    }
    const paid=trace.filter(row=>row.action.startsWith('wheel/'));
    for (const [i,p] of planned.entries()) { p.seconds=paid[i].time; report?.(p); }
  }
  return result;
}

function replayVenue(city: number, v: number, mode: Mode, oldPrices: boolean, stationPolicy: Policy, carried?: DoorLevels) {
  const def = levelForCity(v, city);
  const policy = buyer(mode, (s, run, bought, competing) => {
    let best: {key: DoorUpgrade; price: BigNumber} | undefined;
    for (const key of doorUpgradeIds) {
      if (!run.doorOffered(key)) continue;
      const i = s.door[key];
      let price = run.doorPrice(key);
      if (oldPrices) {
        const old = preCampaignLevels[v].door[key][i];
        price = old === undefined ? undefined : amount(old).mul(cityPriceMultiplier(city));
      }
      if (price && (!competing.lessThen(price) || (!v && !bought && key === 'gear' && !i)) &&
        (!best || price.lessThen(best.price))) best = {key, price};
    }
    return best;
  });
  return runBuyer(v, {city, definition:def, carried, wheel:policy, policy:stationPolicy});
}

export function replay(city: number, mode: Mode, oldPrices = false, levelCount = 7, stationPolicy: Policy = 'even') {
  return Array.from({ length: levelCount }, (_, v) => replayVenue(city, v, mode, oldPrices, stationPolicy));
}

function cli() {
  const [mode, arg, venue, hand, stationPolicy = 'even'] = process.argv.slice(2);
  if (mode === '--calibrate' || mode === '--check') {
    const cities = Array.from({length:crowdBalance.peakCity}, (_, i) => fitCity(i+1));
    const json = '{"cities":[\n' + cities.map(c => JSON.stringify(c)).join(',\n') + '\n]}\n';
    if (mode === '--check') assert.equal(readFileSync(file,'utf8') === json, true, 'Wheel calibration is stale');
    else writeFileSync(file,json);
  } else if (mode === '--verify-compact') {
    const script = fileURLToPath(new URL('./campaign-play-audit.ts', import.meta.url));
    for (const sample of compactProbe.samples) {
      const wheel = [1, 0, sample.motor, sample.size, sample.blade].join(',');
      const output = execFileSync(process.execPath, ['--import', 'tsx', script,
        '--city', String(compactProbe.city), '--level', String(compactProbe.venue), '--wheel', wheel,
        '--warm', String(compactProbe.warm), '--seconds', String(compactProbe.seconds)], {encoding:'utf8'});
      const actual = JSON.parse(output);
      for (const [rate, count] of [['releasedPerSecond', sample.released], ['paidPerSecond', sample.paid]] as const) {
        assert.equal(BigNumber.fromSaveString(actual[rate]).mul(compactProbe.seconds).round().compareToNumber(count), 0,
          'Stale full-venue measurement for ' + wheel + ' ' + rate);
      }
    }
  } else if (mode === '--endpoints') {
    const first = Number(arg ?? 1), last = arg === undefined ? crowdBalance.peakCity : first;
    assert(Number.isInteger(first) && first >= 1 && first <= crowdBalance.peakCity, 'Use --endpoints [CITY]');
    console.log('city,venue,scheduled_per_s,outlets_per_s,motor_service_per_s,assisted_service_per_s,station_deficit_per_s,wheel_deficit_per_s,scheduled_income_per_s,outlet_income_per_s,motor_paid_income_per_s');
    for (let city = first; city <= last; city++) {
      for (const venue of preCampaignLevels.keys()) {
        const run = maxRun(levelForCity(venue, city));
        const demand = run.totalWalkersPerSecond, motor = fittedCapacity(run);
        const { generated, outlets, outletIncome, paid } = wheelReceipts(run, motor);
        console.log([city,venue + 1,demand,outlets,motor,fittedCapacity(run, fit.crankTurnsPerSecond),
          demand - outlets,Math.max(0, outlets - motor),generated.toSaveString(),outletIncome.toSaveString(),paid.toSaveString()].join(','));
      }
    }
  } else if (mode === '--audit') {
    const first = Number(arg ?? 1), last = arg === undefined ? crowdBalance.peakCity : first;
    assert(Number.isInteger(first) && first >= 1 && first <= crowdBalance.peakCity, 'Use --audit [CITY]');
    const shipped: WheelCity[] = JSON.parse(readFileSync(file, 'utf8')).cities;
    assert.equal(shipped.length, crowdBalance.peakCity);
    console.log('city,venue,family,rank,reason,trigger_purchases,paid_purchases,paid_seconds,price,wallet_before,wallet_after,outlets_per_s,largest_wave,service_before,service_after');
    for (let city = first; city <= last; city++) {
      const targets: Purchase[] = [];
      const fitted = fitCity(city, p => targets.push(p));
      assert.deepEqual(shipped[city - 1], fitted, 'Stale wheel prices or caps at city ' + city);
      // A venue resets its wallet and door. Charge every prerequisite again
      // before checking when the newly unlocked rank can actually be bought.
      const venues = replay(city, 'motor');
      const defs = venues.map((rows, v) => {
        assert.deepEqual(doorUpgradeIds.map(k => rows.at(-1)!.door[k]), fitted.caps[v],
          'Incomplete paid wheel at city ' + city + ' venue ' + (v + 1));
        const def = levelForCity(v, city);
        const full = maxRun(def);
        const airportCeiling = Math.max(...fit.airportApproach.map(s => s.paid / s.seconds));
        const target = v === 6 ? Math.min(stationReceipts(full).outlets, airportCeiling) : stationReceipts(full).outlets;
        assert(fittedCapacity(full) + 1e-6 >= target,
          'The final wheel falls short of forecast traffic at city ' + city + ' venue ' + (v + 1));
        return def;
      });
      for (const p of targets) {
        const rows = venues[p.venue - 1], def = defs[p.venue - 1];
        const index = rows.findIndex(r => r.action === 'wheel/' + p.key && r.door[p.key] === p.rank);
        assert(index > 0, 'Missing paid purchase ' + JSON.stringify(p));
        const row = rows[index], previous = rows[index - 1];
        assert.equal(BigNumber.fromSaveString(row.cost).compareTo(BigNumber.fromSaveString(p.price)), 0,
          'Replay paid a different price for ' + JSON.stringify(p));
        const run = new LevelRun(def, { stations: previous.ranks, upgrades: previous.shop, door: previous.door });
        assert.equal(row.bought,p.bought,'Paid rank missed the traffic that priced it: '+JSON.stringify(p));
        // Elapsed time includes buying and operating every prerequisite again.
        // The target is the station purchase that caused this rank to become useful.
        const price = run.doorPrice(p.key);
        assert(price && price.compareTo(BigNumber.fromSaveString(row.cost)) === 0);
        const wallet = BigNumber.fromSaveString(row.walletBefore);
        assert.ok(!wallet.lessThen(price));
        assert.equal(wallet.sub(price).compareTo(BigNumber.fromSaveString(row.walletAfter)), 0);
        assert.equal(run.upgradeDoor(p.key), true, 'The live shop rejected a replayed purchase');
        assert.deepEqual(run.door, row.door);
        console.log([city,p.venue,p.key,p.rank,p.reason,p.bought,row.bought,row.time.toFixed(2),
          p.price,row.walletBefore,row.walletAfter,p.demand.toFixed(2),p.wave.toFixed(2),p.before.toFixed(2),p.after.toFixed(2)].join(','));
      }
    }
  } else if (mode === '--fit') {
    console.log(JSON.stringify(fitCity(Number(arg ?? 1), p => console.error(JSON.stringify(p)))));
  } else if (mode === '--trace') {
    if (!Number.isSafeInteger(Number(arg)) || Number(arg) < 1 || !Number.isInteger(Number(venue))
        || Number(venue) < 1 || Number(venue) > 7 || !['hand','motor'].includes(hand)) throw Error('Use --trace CITY LEVEL motor|hand');
    if (stationPolicy !== 'even' && stationPolicy !== 'single' && stationPolicy !== 'newest') throw Error('Use even, single, or newest station purchase order');
    const rows = replay(Number(arg), hand === 'hand' ? 'hand' : 'motor', false, Number(venue), stationPolicy)[Number(venue)-1];
    for (const row of rows) console.log(JSON.stringify(row));
  } else if (mode === '--summary') {
    const city = Number(arg ?? 1);
    const reference = preCampaignLevels.map((_, i) => runBuyer(i, {city}));
    console.log('city,level,mode,prices,reference_final_rank_s,paid_final_rank_s,paid_renovation_s,total_wheel_spend,wheel_buys,minimum_paid_fraction,first_wheel_s');
    for (const mode of ['hand','motor'] as const) for (const old of [true,false]) {
      for (const [v, rows] of replay(city,mode,old).entries()) {
        const wheels = rows.filter(r => r.action.startsWith('wheel/'));
        const spent = wheels.reduce((s,r) => s.add(BigNumber.fromSaveString(r.cost)), amount(0));
        const minimum = Math.min(...rows.map(r => Number(BigNumber.fromSaveString(r.paidRate).div(BigNumber.fromSaveString(r.generatedRate)).toSaveString())));
        console.log([city,v+1,mode,old ? 'previous' : 'fitted',milestones(reference[v]).duration.toFixed(3),
          milestones(rows).duration.toFixed(3),rows.at(-1)!.time.toFixed(3),spent.toSaveString(),wheels.length,minimum.toFixed(5),
          wheels[0]?.time.toFixed(3) ?? ''].join(','));
      }
    }
  } else throw Error('Use --calibrate, --check, --audit [CITY], --endpoints [CITY], --fit CITY, --summary CITY or --trace CITY LEVEL motor|hand');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) cli();
