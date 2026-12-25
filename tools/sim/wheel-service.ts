/** Offline campaign fitter. Each row keeps the physical size, blades and drive
 * together so a low-speed motor is never interpolated from a stopped wheel. */
import { readFileSync } from 'node:fs';
import preferred from '../../src/game/preferred.json';
import { ratedAngularSpeed } from '../../src/game/gate/BladeProfile';
import { FlywheelDrive, normalCrankSpeed } from '../../src/game/gate/FlywheelDrive';
import { balance, radiusAt, retention } from '../../src/game/UpgradeCatalog';
import { doorSpeed } from '../../src/game/economy/DoorCapacity';
import type { DoorLevels } from '../../src/game/economy/types';
import settings from './crowd-pacing-settings.json';

interface Sample { motor: number; size: number; blade: number; boost: number; pace: number; gear?: number; rate: number }
const samples: Sample[] = JSON.parse(readFileSync(new URL('./wheel-service-samples.json', import.meta.url), 'utf8'));
const byHardware = new Map<string, Sample[]>();
function hardware(d: Pick<DoorLevels,'motor'|'size'|'blade'>) { return [d.motor,d.size,d.blade].join('/'); }
for (const sample of samples) {
  const key = hardware(sample);
  if (!byHardware.has(key)) byHardware.set(key, []);
  byHardware.get(key)!.push(sample);
}

export function measuredHardware(door: DoorLevels, boost?: number) {
  const rows = byHardware.get(hardware(door));
  return rows !== undefined && (boost === undefined || rows.some(p => !p.gear && p.boost === boost));
}

function mix(a: number, b: number, f: number) { return a + (b-a)*Math.max(0,Math.min(1,f)); }
const fit = settings.wheel;
const cache = new Map<string,{motor:number; assist:number; extra:number}>();

/** Measure an extra vehicle wave against concurrent arrivals. The hand applies
 * evenly at 60 Hz, then coasts under the installed flywheel for the recovery window. */
export function wheelService(door: DoorLevels, boost: number, pace: number) {
  const key = [hardware(door),door.gear,door.flywheel,boost,pace].join('/');
  const cached = cache.get(key);
  if (cached) return cached;
  const rows = byHardware.get(hardware(door));
  if (!rows) throw Error('Missing measured wheel ' + hardware(door));
  const motors = rows.filter(p=>!p.gear);
  const boosts = [...new Set(motors.map(p=>p.boost))].sort((a,b)=>a-b);
  function atBoost(multiplier: number, speed = pace) {
    const points = motors.filter(p=>p.boost===multiplier).sort((a,b)=>a.pace-b.pace);
    const upper = points.findIndex(p=>p.pace>=speed-1e-9);
    if (upper < 0) return points[points.length-1].rate;
    if (!upper) return points[0].rate;
    const a=points[upper-1], b=points[upper];
    return mix(a.rate,b.rate,(speed-a.pace)/(b.pace-a.pace));
  }
  const right = boosts.findIndex(b=>b>=boost);
  if (right<0 || boost<boosts[0]) throw Error('Missing measured motor multiplier ' + key);
  const motor = boosts[right]===boost ? atBoost(boost) :
    mix(atBoost(boosts[right-1]),atBoost(boosts[right]),(boost-boosts[right-1])/(boosts[right]-boosts[right-1]));
  const base = doorSpeed(door,0,boost);
  const rated = ratedAngularSpeed(door.blade, radiusAt(door.size, preferred.radius));
  const input = (gear: number) => 2 * Math.PI * fit.crankTurnsPerSecond / balance.gearRatios[gear];
  // These stored throughput samples were measured with the former hard speed ceiling.
  const sampleMotor = doorSpeed(door, 0, 1.25);
  const handSpeed = (gear: number) => Math.min(input(gear), normalCrankSpeed(rated, gear) - sampleMotor);
  const handRows = rows.filter(p => p.gear);
  const handPaces = [...new Set(handRows.map(row => row.pace))];
  const closest = handPaces.reduce((a,b) => Math.abs(a-pace) <= Math.abs(b-pace) ? a : b);
  const hands = handRows.filter(row => row.pace === closest).sort((a,b) => a.gear!-b.gear!);
  if (hands.length!==2) throw Error('Missing hand probes for '+key);
  const normal = atBoost(1.25, hands[0].pace);
  const low = handSpeed(hands[0].gear!), high = handSpeed(hands[1].gear!);
  // Anchor the incremental hand response to measured exits, including cases
  // where a faster blade serves fewer people. The motor owns the baseline.
  function serviceAt(hand: number) {
    const delta = hand <= low ? mix(0,hands[0].rate-normal,hand/low) :
      mix(hands[0].rate-normal,hands[1].rate-normal,(hand-low)/(high-low));
    return Math.max(0,motor+delta);
  }
  const dt = 1 / 60, tau = retention(door.flywheel);
  const drive = new FlywheelDrive(), rating = normalCrankSpeed(rated, door.gear);
  const effort = tau ? input(door.gear) : Math.min(input(door.gear), Math.max(0, rating - base));
  const assist = serviceAt(doorSpeed(door, fit.crankTurnsPerSecond, boost) - base);
  let extra = 0;
  for (let tick = 0; tick < (fit.assistSeconds + fit.coastSeconds) * 60; tick++) {
    const crank = tick < fit.assistSeconds * 60 ? effort : 0;
    const hand = tau ? drive.step(dt, crank, base, rating, tau) : crank;
    extra += (serviceAt(hand) - motor) * dt;
  }
  const result = {motor,assist,extra};
  cache.set(key,result);
  return result;
}
