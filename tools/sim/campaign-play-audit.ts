/** Replay GameSession and World in an isolated, in-memory player save. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { BigNumber } from '../../src/game-data/BigNumber';
import { GameSession } from '../../src/game/GameSession';
import { World } from '../../src/game/World';
import { PassengerFares } from '../../src/game/economy/PassengerFares';
import { levelForCity } from '../../src/game/economy/Balance';
import { startingCredit } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { crowdBalance, levelCrowdPeak } from '../../src/game/economy/CrowdProgression';
import { keepInstalledDoor, wheelAfterLevel } from '../../src/game/economy/WheelSteps';
import { doorHardCaps, doorUpgradeIds } from '../../src/game/economy/types';
import { PlayerSave, SAVE_KEY } from '../../src/storage/PlayerSave';
import { readSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';
import { runBuyer, type PurchaseRow } from './crowd-pacing';
import { calibratedCrowdStep } from '../../src/game/economy/CrowdProgression';
import { WheelOccupancy } from './wheel-occupancy';

const { values } = parseArgs({ options: {
  city: { type: 'string', default: '1' }, level: { type: 'string', default: '7' },
  state: { type: 'string' }, purchase: { type: 'string' }, wheel: { type: 'string' },
  warm: { type: 'string', default: '60' }, seconds: { type: 'string', default: '45' },
  hand: { type: 'string', default: '0' }, 'hand-at': { type: 'string', default: '0' }, width: { type: 'string', default: '390' },
  height: { type: 'string', default: '844' }, occupancy: { type: 'boolean' },
  'neutral-managers': { type: 'boolean' },
  'wheel-image': { type: 'string' }, maxwalkers: { type: 'boolean' }, seed: { type: 'string', default: '1977' },
  'min-fill': { type: 'string' }, 'min-paid-share': { type: 'string' },
  'min-supply-share': { type: 'string' }, 'min-turns': { type: 'string' },
} });

function numeric(text: string, minimum: number, integer = false) {
  const value = Number(text);
  assert(Number.isFinite(value) && value >= minimum && (!integer || Number.isSafeInteger(value)), 'Invalid numeric input ' + text);
  return value;
}
function threshold(name: 'min-fill' | 'min-paid-share' | 'min-supply-share' | 'min-turns') {
  const arg = values[name];
  if (arg === undefined) return;
  const value = numeric(arg, 0);
  assert(name === 'min-turns' || value <= 1, name + ' must be between zero and one');
  return value;
}
const minFill = threshold('min-fill'), minPaidShare = threshold('min-paid-share');
const minSupplyShare = threshold('min-supply-share'), minTurns = threshold('min-turns');
const city = numeric(values.city!, 1, true), local = numeric(values.level!, 1, true);
const warm = numeric(values.warm!, 0, true), duration = numeric(values.seconds!, 1, true);
const handAt = numeric(values['hand-at']!, 0);
const hand = numeric(values.hand!, 0), width = numeric(values.width!, 1, true), height = numeric(values.height!, 1, true);
const def = levelForCity(local - 1, city);
const seed = new LevelRun(def).snapshot();
assert(!(values.purchase && values.state), 'Choose one recorded purchase or a state preset');
const purchase: PurchaseRow | undefined = values.purchase ? JSON.parse(readFileSync(values.purchase, 'utf8')) : undefined;
const state = values.state ?? (purchase ? 'purchase' : 'max');

if (purchase) {
  assert(Array.isArray(purchase.ranks) && purchase.ranks.length === def.stations.length
    && purchase.ranks.every((v, i) => Number.isInteger(v) && v >= (i ? 0 : 1) && v <= def.maxStationLevel), 'Invalid purchase ranks');
  assert(Array.isArray(purchase.shop) && purchase.shop.every(id => def.upgrades.some(u => u.id === id)), 'Invalid purchased upgrades');
  seed.stations = purchase.ranks.slice();
  seed.upgrades = purchase.shop.slice();
} else if (state === 'max') {
  seed.stations.fill(def.maxStationLevel);
  seed.upgrades = def.upgrades.map(u => u.id);
} else if (state !== 'entry') {
  const step = numeric(state, 1, true);
  const ranks = def.maxStationLevel * def.stations.length - 1;
  const row = runBuyer(local - 1, { city }).find(purchase => calibratedCrowdStep(def.id, purchase.bought, ranks) === step);
  assert(row, 'State must be entry, max, or a recorded step');
  seed.stations = row.ranks.slice();
  seed.upgrades = row.shop.slice();
}
const wheel = values.wheel ?? (purchase ? 'purchase' : state === 'entry' ? 'base' : 'max');
const installed = /^\d+(,\d+){4}$/.test(wheel) ? wheel.split(',').map(Number) : undefined;
assert(installed || ['base', 'max', 'carried', 'purchase'].includes(wheel), 'Use a wheel preset or gear,flywheel,motor,size,blade');
// This preset follows the buyer who bought every offered tutorial gear.
const carried = wheelAfterLevel({...seed.door, gear: city > 1 || local > 1 ? levelForCity(0, 1).door.gear.length : 0});
for (const key of doorUpgradeIds) {
  const cap = def.door[key].length;
  if (installed) {
    const rank = installed[doorUpgradeIds.indexOf(key)];
    assert(Number.isSafeInteger(rank) && rank <= doorHardCaps[key], 'Invalid native rank for '+key);
    seed.door[key] = rank;
  }
  if (wheel === 'max') seed.door[key] = cap;
  if (wheel === 'carried') seed.door[key] = carried[key];
  if (wheel === 'purchase') {
    const rank = purchase?.door?.[key];
    assert(typeof rank === 'number' && Number.isInteger(rank) && rank >= 0 && rank <= Math.max(cap, carried[key]), 'Invalid purchased wheel rank');
    seed.door[key] = rank;
  }
}

keepInstalledDoor(def,seed);

const randomSeed = numeric(values.seed!, 0, true);
let randomState = randomSeed, elapsed = 0;
Math.random = () => {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  return randomState / 4294967296;
};
Date.now = () => 1_800_000_000_000 + Math.round(elapsed * 1000);
let saved = JSON.stringify({
  version: 3, wheelCatalog: 1, venueLayout: 'itinerary', location: city - 1, levelIndex: local - 1, run: seed, stationCreditUnit: 'passengers',
  stationCredit: state === 'entry' ? startingCredit(def) : def.stations.map(() => 0),
  ...(values['neutral-managers'] && { managers: {}, managerGiftBoxes: [], managerGiftSchedule: 1 }),
  rings: '0', levelSpentRings: '0', levelPeakRings: '0', gems: '0',
});
Object.assign(globalThis, {
  localStorage: { getItem: (key: string) => key === SAVE_KEY ? saved : null, setItem: (_key: string, value: string) => { saved = value; } },
  window: new EventTarget(), document: new EventTarget(),
});

const amounts = () => def.stations.map(() => new BigNumber());
const released = amounts(), paid = amounts(), rings = amounts();
let windowOpen = false;
const release = PassengerFares.prototype.release;
PassengerFares.prototype.release = function (i, n, multiplier) {
  release.call(this, i, n, multiplier);
  if (windowOpen) released[i].add(n);
};
const settle = PassengerFares.prototype.settleAtDoor;
PassengerFares.prototype.settleAtDoor = function (i, n, tip, out, multiplier) {
  const result = settle.call(this, i, n, tip, out, multiplier);
  if (windowOpen) {
    paid[i].add(n);
    rings[i].add(out);
  }
  return result;
};

const world = new World(readSettings(preferred));
const game = new GameSession(new PlayerSave(), world);
const run = game.run;
try {
  assert.deepEqual(run.stationLevels, seed.stations, 'Replay loaded a different station layout or progress');
  assert.equal(run.def.layoutId, def.layoutId, 'Replay loaded a different venue');
  world.resize(width, height, height);
  const injected = values.maxwalkers ? Number(levelCrowdPeak(crowdBalance.peakCity,crowdBalance.levelsPerCity).toIntegerString()) : 0;
  if (injected) world.fillWalkerCrowd(injected);
  const occupancy = values.occupancy || values['wheel-image'] || minFill !== undefined || minTurns !== undefined
    ? new WheelOccupancy() : undefined;
  let admittedAtStart = 0;
  const sum = new BigNumber(), frames: number[] = [];
  const queued = () => world.plazaSnapshot().queued.map(n => new BigNumber().set(n));
  let before = amounts();
  // Feed the hand one angular increment per physics tick. A 15 Hz input
  // pulse otherwise gets retained by the flywheel across four ticks.
  const fps = 60, step = 1 / fps;
  for (let frame = 0; frame < (warm + duration) * fps; frame++) {
    if (frame === warm * fps) {
      before = queued();
      admittedAtStart = game.data.levelAdmitted;
      windowOpen = true;
      occupancy?.begin(world);
    }
    elapsed = (frame + 1) * step;
    if (hand && frame >= handAt * fps) world.crank(hand * 2 * Math.PI * step, step);
    world.update(step);
    if (windowOpen && (frame + 1) % 30 === 0) occupancy?.sample(world, elapsed,
      frame + 1 === (warm+duration)*fps ? values['wheel-image'] : undefined);
    if (windowOpen && (frame + 1) % 4 === 0) {
      const live = world.liveWalkerCount();
      assert(live <= Math.max(injected,run.liveWalkerLimit), 'Live population exceeded its capacity');
      sum.add(live);
      frames.push(live);
    }
  }
  const after = queued(), encode = (v: BigNumber) => v.toSaveString();
  const total = (v: BigNumber[]) => v.reduce((n, item) => n.add(item), new BigNumber());
  const rate = (v: BigNumber) => new BigNumber().set(v).div(duration);
  const rows = def.stations.map((station, i) => {
    const error = new BigNumber().set(before[i]).add(released[i]).sub(paid[i]).sub(after[i]);
    assert.equal(error.round().compareToNumber(0), 0, 'Passenger conservation at ' + station.id);
    const rank = run.stationLevels[i], fare = run.stationValue(i), seconds = run.outingSeconds(i);
    const flow = run.emissionRateAt(i, rank, new BigNumber());
    return {
      station: station.id, rank, secondsPerDeparture: seconds,
      walkersPerDeparture: run.outingCount(i),
      ringsPerPaidPassenger: encode(fare), referenceSalesPerSecond: run.referenceSalesPerSecond(i),
      lifetimeSeconds: run.walkerLifetime(i), targetLive: encode(run.stationPopulationAt(i, rank, new BigNumber())),
      targetReleasesPerSecond: encode(flow), releasesPerSecond: encode(rate(released[i])), paidPerSecond: encode(rate(paid[i])),
      referenceRingsPerSecond: encode(run.referenceIncomeAt(i, rank, new BigNumber())),
      scheduledRingsPerSecond: encode(new BigNumber().set(flow).mul(fare)),
      basePaidRingsPerSecond: encode(rate(paid[i]).mul(fare)), paidRingsPerSecondIncludingFling: encode(rate(rings[i])),
    };
  });
  const releasedCount = total(released), paidCount = total(paid);
  assert.equal(paidCount.round().compareToNumber(game.data.levelAdmitted - admittedAtStart), 0,
    'Paid-exit counter differs from GameSession admissions');
  const report = occupancy?.report(world);
  assert.equal(frames.length, duration * fps / 4, 'Incomplete live population sample window');
  if (report) assert.equal(report.samples.length, duration * 2, 'Incomplete wheel sample window');
  const targetReleaseRate = total(rows.map(row => BigNumber.fromSaveString(row.targetReleasesPerSecond)));
  const releasedRate = rate(releasedCount), paidRate = rate(paidCount);
  const paidShare = releasedCount.compareToNumber(0) > 0 ? new BigNumber().set(paidCount).div(releasedCount) : undefined;
  const supplyShare = targetReleaseRate.compareToNumber(0) > 0 ? new BigNumber().set(releasedRate).div(targetReleaseRate) : undefined;
  const checks: {metric:string; minimum:number; passed:boolean}[] = [];
  if (minFill !== undefined) checks.push({metric:'carryingHalfCoverage.p10',minimum:minFill,passed:report!.carryingHalfCoverage.p10 >= minFill});
  if (minTurns !== undefined) checks.push({metric:'turns',minimum:minTurns,passed:Math.abs(report!.turns) >= minTurns});
  if (minPaidShare !== undefined) checks.push({metric:'paidShareOfReleases',minimum:minPaidShare,passed:!!paidShare && paidShare.compareToNumber(minPaidShare) >= 0});
  if (minSupplyShare !== undefined) checks.push({metric:'releaseShareOfSchedule',minimum:minSupplyShare,passed:!!supplyShare && supplyShare.compareToNumber(minSupplyShare) >= 0});
  const accepted = checks.length ? checks.every(check=>check.passed) : undefined;
  if (accepted === false) process.exitCode = 1;
  const atLimit = frames.filter(n=>n >= run.liveWalkerLimit).length;
  frames.sort((a, b) => a - b);
  console.log(JSON.stringify({
    seed: randomSeed, injectedTarget: injected || undefined, occupancy: report,
    acceptance: checks.length ? {passed:accepted, checks} : undefined,
    city, level: local, layout: def.layoutId, state, crowdStep: run.crowdStep, wheel,
    installed: {...run.door}, compartments: world.gate.contact.compartments,
    measuredRpm: report ? 60 * report.turns / duration : undefined,
    handTurnsPerSecond: hand, handFromSeconds: hand ? handAt : undefined, warmupSeconds: warm, windowSeconds: duration, viewport: [width, height], renderSamples: frames.length,
    targetLive: encode(run.crowdTargetAtProgress(new BigNumber())),
    fittedLive: encode(total(rows.map(row => BigNumber.fromSaveString(row.targetLive)))),
    meanLiveWalkers: encode(sum.div(frames.length)), p10Live: frames[Math.floor(frames.length * .1)],
    p90Live: frames[Math.floor(frames.length * .9)], minLive: frames[0], maxLive: frames.at(-1),
    targetReleasesPerSecond: encode(targetReleaseRate), releasedPerSecond: encode(releasedRate), paidPerSecond: encode(paidRate),
    releaseShareOfSchedule: supplyShare ? encode(supplyShare) : null, paidShareOfReleases: paidShare ? encode(paidShare) : null,
    liveLimit: run.liveWalkerLimit, samplesAtOrAboveLiveLimit: atLimit / frames.length,
    unpaidAtStart: encode(total(before)), unpaidAtEnd: encode(total(after)), rows,
  }, null, 2));
} finally {
  game.destroy();
  world.dispose();
}
