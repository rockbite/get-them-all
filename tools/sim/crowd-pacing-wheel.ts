/** Fit wheel prices to station traffic and verify the charged prices against each venue’s competing purchases. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity, preCampaignLevels } from '../../src/game/economy/Balance';
import { crowdBalance } from '../../src/game/economy/CrowdProgression';
import { measuredHardware, wheelService } from './wheel-service';
import { EvacuationEffects } from '../../src/game/economy/EvacuationEffects';
import { managerBonuses, readManagerProgress } from '../../src/game/managers/ManagerEconomy';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { doorUpgradeIds, doorHardCaps, type DoorLevels, type DoorUpgrade, type LevelDef } from '../../src/game/economy/types';
import { keepInstalledDoor, wheelAfterLevel } from '../../src/game/economy/WheelSteps';
import shipped from '../../src/game/data/crowd-wheel-prices.json';
import { cityPriceMultiplier } from '../../src/game/economy/EconomicReference';
import { amount, emptyDoor, milestones, runBuyer, type BuyerState, type Policy, type WheelPolicy } from './crowd-pacing';
import { serviceCapacity } from './Hands';
import { doorSpeed } from '../../src/game/economy/DoorCapacity';
import settings from './crowd-pacing-settings.json';
import egress from './station-egress-rates.json';
import { paceStep } from './physical-pace';
import compactProbe from './compact-wheel-probes.json';
import stationService from './station-door-service.json';

const fit = settings.wheel;
type Mode = 'motor' | 'hand';
const caps = (def: LevelDef) => Object.fromEntries(doorUpgradeIds.map(k => [k, def.door[k].length])) as DoorLevels;
const file = new URL('../../src/game/data/crowd-wheel-prices.json', import.meta.url);
type RankPrices = Record<DoorUpgrade, string[]>;
// Created by balance:doors only when a measured proposal is adopted.
const planFile = new URL('./campaign-door-plan.json', import.meta.url);
const plan: { cities: DoorLevels[][]; fixedPrices?: RankPrices } | undefined =
  existsSync(planFile) ? JSON.parse(readFileSync(planFile, 'utf8')) : undefined;
const prices = (): RankPrices => ({ gear: [], motor: [], size: [], blade: [], flywheel: [] });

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
  return new LevelRun(s.def, keepInstalledDoor(s.def, { stations: s.ranks, upgrades: [...s.shop], door: s.door }), guaranteedManagers(s.def));
}

// Historical physical samples are indexed by transport layout; a later city can use
// a different station layout in the same campaign slot.
function measuredLayout(def: LevelDef) {
  const campaign = def.campaign!;
  return campaign.layoutIndex ?? campaign.levelIndex;
}

export function stationEgressCeiling(run: LevelRun, station: number) {
  const source = run.denseTraffic ? egress.venues : egress.individualPaths;
  const bands = source[measuredLayout(run.def)];
  const pace = Math.max(0, Math.min(bands.length - 1, Math.log(run.stationWalkSpeeds[station]) / Math.log(paceStep)));
  const lo = Math.floor(pace), hi = Math.ceil(pace);
  return bands[lo][station] + (bands[hi][station] - bands[lo][station]) * (pace - lo);
}

// The station schedule and fares own generated income. Only physically served
// passengers contribute to a purchase's funding while the wheel is a bottleneck.
export function stationReceipts(run: LevelRun) {
  const generated = new BigNumber(), outletIncome = new BigNumber(), part = new BigNumber();
  let outlets = 0, largestWave = 0, peopleInTransit = 0;
  run.stationLevels.forEach((rank, i) => {
    const rate = run.walkersPerSecond(i);
    const released = Math.min(rate, stationEgressCeiling(run, i));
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
  const venue = measuredLayout(run.def) + 1;
  const control = fit.routeControls.find(c => c.venue === venue);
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

/** Match observed receipts to the venue, hardware, motor boost and walking pace.
 * A station-fed replay includes the approach and held departures at a full plaza. */
function motorAt(run: LevelRun, door: DoorLevels) {
  const boost = run.motorMultiplierAt(door.motor);
  const measured = wheelService(door, boost, run.walkSpeed).motor;
  // Dense pavement can feed a compact door faster than the isolated feeder.
  // An exact hardware and pace match uses the observed station-fed exits.
  const campaign = run.def.campaign!;
  const observations = stationService.filter(sample => sample.venue === measuredLayout(run.def) + 1
    && sample.motor === door.motor && sample.size === door.size && sample.blade === door.blade
    && sample.boost === boost && Math.abs(sample.pace - run.walkSpeed) < 1e-9);
  if (observations.length) {
    // Rows are ordered by city. A crowded late-city trial cannot stand in for
    // the smaller plaza's supply. Interpolate only between the same hardware.
    const upper = observations.findIndex(s => s.city >= campaign.displayedCity);
    const right = observations[upper < 0 ? observations.length - 1 : upper];
    if (upper <= 0 || right.city === campaign.displayedCity) return right.paid / right.seconds;
    const left = observations[upper - 1];
    const share = (campaign.displayedCity - left.city) / (right.city - left.city);
    return (1 - share) * left.paid / left.seconds + share * right.paid / right.seconds;
  }
  const shaft = doorSpeed(door, 0, boost);
  const sameMotor = (motor: number) => Math.abs(doorSpeed({...door, motor}, 0, boost) - shaft) < 1e-9;
  for (const sample of fit.venueMotorLimits) {
    if (measuredLayout(run.def) === sample.venue-1 && sameMotor(sample.motor)
        && door.size === sample.size && door.blade === sample.blade && boost === sample.boost
        && Math.abs(run.walkSpeed-sample.pace) < 1e-9) {
      return Math.min(measured, sample.paid / sample.seconds);
    }
  }
  return measured;
}

export function fittedCapacity(run: LevelRun, hand = 0) {
  if (!run.door.motor || !measuredHardware(run.door,run.motorMultiplier)) return serviceCapacity(run,hand);
  const service = wheelService(run.door,run.motorMultiplier,run.walkSpeed);
  const motor = motorAt(run,run.door);
  return hand ? service.assist * motor / service.motor : motor;
}

interface Purchase {
  city: number; venue: number; key: DoorUpgrade; rank: number; bought: number; reason: string;
  price: string; demand: number; wave: number; before: number; after: number; seconds: number;
}

const driveFamilies = ['motor','size','blade'] as const;
function stationDoorTarget(def: LevelDef, v: number, previous: DoorLevels) {
  const full = maxRun(def);
  const endpoint = fit.stationDoors.find(row => row.venue === v + 1
    && (row.maxLive === undefined || full.liveWalkerLimit <= row.maxLive));
  assert(endpoint, 'Missing measured door for venue ' + (v+1));
  const target: DoorLevels = {gear:Math.max(v >= 4 ? 2 : 1,previous.gear), flywheel:Math.max(1,previous.flywheel),
    motor:endpoint.motor, size:endpoint.size, blade:endpoint.blade};
  for (const key of driveFamilies) {
    assert(target[key] >= previous[key], 'Later venue has fewer '+key+' ranks in city '+def.campaign!.displayedCity);
  }
  return target;
}

/** Fit a debut rank using the venue's measured wheel configurations and station purchase windows. */
function fitStationDoor(city: number, v: number, def: LevelDef, target: DoorLevels,
  report?: (p: Purchase) => void) {
  const load = stationReceipts(maxRun(def)).outlets;
  // Each venue sells its prerequisites again. Advance through compact physical
  // configurations before adding late shapes and the last motor step.
  const order: DoorUpgrade[] = [];
  const placed = emptyDoor();
  function add(key: DoorUpgrade) {
    if (placed[key] < target[key]) { placed[key]++; order.push(key); }
  }
  add('gear'); add('motor'); add('flywheel');
  for (let rank = 2; rank <= target.motor; rank++) {
    add('motor');
    if (rank <= 4) add('size');
    if (rank === 7) {
      while (placed.size < target.size) add('size');
      // A large Scoop already runs at its blade speed limit on motor 7.
      // Fit the Impeller before charging for the higher motor speed.
      add('blade');
    }
    if (rank === 2) add('blade');
    if (rank <= 4) { add('gear'); add('flywheel'); }
  }
  for (const key of doorUpgradeIds) while (placed[key] < target[key]) add(key);
  const endState = new LevelRun(def, {stations:def.stations.map(() => def.maxStationLevel),
    upgrades:def.upgrades.map(u => u.id), door:target}, guaranteedManagers(def));
  const forecastAtPeak = fittedCapacity(endState);
  const high = amount(0);
  const planned: Purchase[] = [];
  let lastBought = -1;
  const policy = buyer('motor', (state, run, bought, competing) => {
    const step = planned.length, key = order[step];
    if (!key) return;
    const previousHigh = amount(high);
    if (high.lessThen(competing)) high.set(competing);
    if (bought === lastBought || !previousHigh.lessThen(competing) || !run.doorOffered(key)) return;
    const {outlets, largestWave} = stationReceipts(run);
    const before = fittedCapacity(run);
    // Quote each part as traffic outgrows its predecessor. A late prerequisite
    // still needs a distinct saving opportunity before peak demand arrives.
    const share = (step / order.length) ** 2;
    const lastBusMotor = city === compactProbe.city && v + 1 === compactProbe.venue && key === 'motor' && step === order.length - 1
      ? compactProbe.samples.find(p => p.motor === state.door.motor && p.size === state.door.size && p.blade === state.door.blade)
      : undefined;
    const trigger = lastBusMotor ? Math.min(load, lastBusMotor.paid / compactProbe.seconds) : load * Math.max(share * fit.minimumLoadShare, Math.min(before / forecastAtPeak, share));
    if (step > 2 && outlets < trigger) return;
    let price = amount(competing).mul(fit.competingPriceShare).round();
    if (!previousHigh.lessThen(price) || competing.lessThen(price)) price = amount(competing).floor();
    if (step === 0) price = BigNumber.fromSaveString(fit.tutorialGearPrice).mul(cityPriceMultiplier(city));
    if (!previousHigh.lessThen(price) || competing.lessThen(price)) return;
    const rank = state.door[key] + 1;
    const after = new LevelRun(def, {stations:state.ranks, upgrades:[...state.shop],
      door:{...state.door, [key]:rank}}, guaranteedManagers(def));
    planned.push({city,venue:v+1,key,rank,bought,price:price.toSaveString(),reason:'station traffic',
      demand:outlets,wave:largestWave,before,after:fittedCapacity(after),seconds:0});
    lastBought = bought;
    return {key, price};
  });
  const trace = runBuyer(v, {city,definition:def,wheel:policy});
  const installed = trace.at(-1)!.door;
  assert.deepEqual(installed,target,'Unfunded endpoint in city ' + city + ' venue ' + (v+1));

  const paid = trace.filter(row => row.action.startsWith('wheel/'));
  planned.forEach((p,i) => {p.seconds = paid[i].time; report?.(p);});
}

function openingPrices(city: number, def: LevelDef, report?: (p: Purchase) => void) {
  const handSchedule = city === 1 ? fit.firstVenueHandUpgrades : undefined;
  const quotes = prices();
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
        if (door.motor < 4) {
          const capacity = motorAt(run,{...door,motor:door.motor + 1});
          if (capacity > before * 1.005 && (before < outlets || Math.abs(capacity-target) < target-before)) {
            key='motor'; after=capacity; reason='motor load';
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
    if (key==='gear' && rank===1) {
      price=BigNumber.fromSaveString(fit.tutorialGearPrice).mul(cityPriceMultiplier(city));
    } else if (price.compareTo(previous)<=0 || competing.lessThen(price)) return;
    if (rank>1) {
      const floor=BigNumber.fromSaveString(quotes[key][rank-2]).mul(fit.minimumSuccessivePriceFactor).ceil();
      if (price.lessThen(floor)) price=floor;
      if (competing.lessThen(price)) return;
    }
    assert.equal(quotes[key].length+1,rank);
    quotes[key].push(price.toSaveString());
    planned.push({city,venue:1,key,rank,bought,reason,price:price.toSaveString(),demand:outlets,
      wave:largestWave,before,after,seconds:0});
    lastBought=bought;
    return {key,price};
  });
  const trace=runBuyer(0,{city,definition:def,wheel:policy});

  if (handSchedule) {
    for (const family of ['gear', 'flywheel'] as const) {
      assert.deepEqual(planned.filter(p => p.key === family).map(p => p.bought), handSchedule[family],
        'Opening ' + family + ' ranks need distinct, affordable purchase windows');
    }
  }
  const paid=trace.filter(row=>row.action.startsWith('wheel/'));
  for (const [i,p] of planned.entries()) { p.seconds=paid[i].time; report?.(p); }
  return quotes;
}

function fitCity(city: number, catalog: RankPrices, report?: (p: Purchase) => void) {
  const venues: DoorLevels[] = [];
  let previous = emptyDoor();
  for (const v of preCampaignLevels.keys()) {
    const def = venueForFit(city, v);
    // Only the venue that first offers a rank sets its campaign price.
    const debut = (p: Purchase) => {
      if (p.rank <= catalog[p.key].length) return;
      assert.equal(p.rank, catalog[p.key].length + 1);
      catalog[p.key].push(p.price);
      report?.(p);
    };
    let target: DoorLevels;
    if (plan) {
      target = plan.cities[city - 1][v];
      for (const key of doorUpgradeIds) {
        assert(Number.isInteger(target[key]) && target[key] >= previous[key] && target[key] <= doorHardCaps[key],
          'Invalid planned ' + key + ' at city ' + city + ' venue ' + (v + 1));
        if (plan.fixedPrices && catalog[key].length < target[key]) {
          assert(plan.fixedPrices[key].length >= target[key], 'No fixed price for ' + key + ' ' + target[key]);
          catalog[key] = plan.fixedPrices[key].slice(0, target[key]);
        }
      }
      if (!plan.fixedPrices) {
        // Preserve the tutorial's authored purchase windows for its returning hand ranks.
        if (v === 0) openingPrices(city, def, p => { if (p.rank <= target[p.key]) debut(p); });
        if (doorUpgradeIds.some(key => target[key] > catalog[key].length)) {
          fitStationDoor(city, v, def, target, debut);
        }
      }
    } else if (v === 0) {
      const opening = openingPrices(city, def, debut);
      target = emptyDoor();
      for (const key of doorUpgradeIds) target[key] = opening[key].length;
    } else {
      target = stationDoorTarget(def, v, previous);
      if (doorUpgradeIds.some(key => target[key] > catalog[key].length)) {
        fitStationDoor(city, v, def, target, debut);
      }
    }
    for (const quest of def.quests ?? []) {
      if (quest.type === 'door') assert(target[quest.upgrade] >= quest.level, 'Unreachable quest '+def.id+'/'+quest.id);
    }
    venues.push(target);
    previous = target;
  }
  return venues;
}

// A single-city diagnostic can reuse ranks introduced in earlier baked cities.
function catalogBefore(city: number) {
  const catalog = prices();
  for (const venues of shipped.cities.slice(0, city - 1)) {
    for (const venue of venues) for (const key of doorUpgradeIds) {
      if (venue[key] > catalog[key].length) catalog[key] = shipped.prices[key].slice(0, venue[key]);
    }
  }
  return catalog;
}

function replayVenue(city: number, v: number, mode: Mode, oldPrices: boolean, stationPolicy: Policy, carried: DoorLevels) {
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
  let carried = emptyDoor();
  if (city > 1) carried = wheelAfterLevel({...carried, gear: levelForCity(0, 1).door.gear.length});
  return Array.from({ length: levelCount }, (_, v) => {
    const rows = replayVenue(city, v, mode, oldPrices, stationPolicy, carried);
    carried = wheelAfterLevel(rows.at(-1)!.door);
    return rows;
  });
}

function cli() {
  const [mode, arg, venue, hand, stationPolicy = 'even'] = process.argv.slice(2);
  if (mode === '--calibrate' && arg) {
    const city = Number(arg);
    assert(Number.isInteger(city) && city >= 1 && city <= crowdBalance.peakCity);
    const catalog = catalogBefore(city);
    const venues = fitCity(city, catalog);
    console.log(JSON.stringify(venues.map(caps => Object.fromEntries(
      doorUpgradeIds.map(key => [key, catalog[key].slice(0, caps[key])])))));
  } else if (mode === '--calibrate' || mode === '--check') {
    const catalog = prices();
    const cities = Array.from({length:crowdBalance.peakCity}, (_, i) => fitCity(i+1, catalog));
    const json = '{"prices":' + JSON.stringify(catalog) + ',"cities":[\n' + cities.map(c => JSON.stringify(c)).join(',\n') + '\n]}\n';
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
    const catalog = catalogBefore(first);
    assert.equal(shipped.cities.length, crowdBalance.peakCity);
    console.log('city,venue,family,rank,reason,trigger_purchases,paid_purchases,paid_seconds,price,wallet_before,wallet_after,outlets_per_s,largest_wave,service_before,service_after');
    for (let city = first; city <= last; city++) {
      const targets: Purchase[] = [];
      const fitted = fitCity(city, catalog, p => targets.push(p));
      assert.deepEqual(shipped.cities[city - 1], fitted, 'Stale wheel prices or caps at city ' + city);
      // Replay purchases from the venue’s starting gear.
      const venues = replay(city, 'motor');
      const defs = venues.map((rows, v) => {
        const def = levelForCity(v, city);
        const last = rows.at(-1)!;
        assert.equal(last.action, 'renovate');
        for (const key of doorUpgradeIds) {
          const owned = last.door[key], cap = fitted[v][key];
          if (owned >= cap) continue;
          // The buyer can renovate before an expensive returning rank in a smaller venue.
          const nextPrice = BigNumber.fromSaveString(catalog[key][owned]);
          assert(amount(def.finishPrice).lessThen(nextPrice), 'Affordable rank skipped in ' + def.id + '/' + key);
          console.error('City %d venue %d renovated with %s %d/%d', city, v + 1, key, owned, cap);
        }
        if (v > 0) return def; // Endpoints here are checked in the full station and crowd replay.
        const full = maxRun(def);
        const target = stationReceipts(full).outlets;
        assert(fittedCapacity(full) + 1e-6 >= target,
          'The final wheel falls short of forecast traffic at city ' + city + ' venue ' + (v + 1));
        return def;
      });
      for (const p of targets) {
        const rows = venues[p.venue - 1];
        const paid = rows.find(r => r.action === 'wheel/' + p.key && r.door[p.key] === p.rank);
        assert(paid && paid.bought === p.bought, 'Debut rank missed its station purchase window: '+JSON.stringify(p));
        assert.equal(paid.cost, p.price);
      }
      for (const [v, rows] of venues.entries()) {
        for (const [index, row] of rows.entries()) {
          if (!row.action.startsWith('wheel/')) continue;
          const key = row.action.slice(6) as DoorUpgrade;
          const rank = row.door[key], previous = rows[index - 1], def = defs[v];
          const run = new LevelRun(def, keepInstalledDoor(def, { stations: previous.ranks, upgrades: previous.shop, door: previous.door }), guaranteedManagers(def));
          const price = run.doorPrice(key)!;
          assert.equal(price.compareTo(BigNumber.fromSaveString(catalog[key][rank - 1])), 0);
          assert.equal(price.compareTo(BigNumber.fromSaveString(row.cost)), 0);
          const wallet = BigNumber.fromSaveString(row.walletBefore);
          assert.ok(!wallet.lessThen(price));
          assert.equal(wallet.sub(price).compareTo(BigNumber.fromSaveString(row.walletAfter)), 0);
          const {outlets, largestWave} = stationReceipts(run);
          const before = fittedCapacity(run);
          assert.equal(run.upgradeDoor(key), true, 'The live shop rejected a replayed purchase');
          assert.deepEqual(run.door, row.door);
          const debut = targets.find(p => p.venue === v + 1 && p.key === key && p.rank === rank);
          console.log([city,v+1,key,rank,debut?.reason ?? 'returning rank',debut?.bought ?? '',row.bought,row.time.toFixed(2),
            row.cost,row.walletBefore,row.walletAfter,outlets.toFixed(2),largestWave.toFixed(2),before.toFixed(2),fittedCapacity(run).toFixed(2)].join(','));
        }
      }
    }
  } else if (mode === '--fit') {
    const city = Number(arg ?? 1);
    fitCity(city, catalogBefore(city), p => console.log(JSON.stringify(p)));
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
