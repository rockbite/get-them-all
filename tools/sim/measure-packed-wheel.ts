/** Measure individual paid exits with actual people waiting across the entire mouth.
 * A station-free feeder isolates what a particular wheel can do from station cadence. */
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { doorHardCaps } from '../../src/game/economy/types';
import { balance, radiusAt } from '../../src/game/UpgradeCatalog';
import { doorSpeed } from '../../src/game/economy/DoorCapacity';
import { ratedAngularSpeed } from '../../src/game/gate/BladeProfile';
import preferred from '../../src/game/preferred.json';
import fit from './crowd-pacing-settings.json';
import wheelTuning from '../../src/game/data/wheel-flow.json';
import { measureWheelOutlet } from '../../src/game/crowd/SuppliedWheelProbe';
export { measureWheelOutlet };

const sizes = [0, 3, 6, 9, 12];
const paces = [1, 1.15 ** 4];
const topGear = balance.gearRatios.length - 1;
const destination = new URL('../../src/game/data/packed-wheel-capacity.json',import.meta.url);
// Keep measured intermediate speeds when a gear balance change extends the grid.
const previousFractions: number[] = existsSync(destination) ? JSON.parse(readFileSync(destination,'utf8')).fractions : [];
const fastest = 1 + topGear*balance.handTopPerGear;
const fractions = [...new Set([0, .20, .55, 1, ...previousFractions.filter(f => f < fastest), fastest])].sort((a,b) => a-b);

interface Row { size:number; blade:number; rates:number[][] }

async function bake(extend: boolean) {
  const rates: Record<number, number[][][]> = Object.fromEntries(sizes.map(size => [size, []]));
  const previous = existsSync(destination) ? JSON.parse(readFileSync(destination,'utf8')) : undefined;
  if (extend && previous) {
    for (const [name, axis] of Object.entries({sizes, paces, fractions})) {
      if (JSON.stringify(previous[name]) !== JSON.stringify(axis)) throw Error('Wheel measurement axis changed: ' + name);
    }
    Object.assign(rates,previous.rates);
  }
  const jobs = sizes.flatMap(size => Array.from({length:doorHardCaps.blade+1}, (_, blade) => ({size,blade})))
    .filter(({size,blade}) => !rates[size][blade]);
  const workers = Math.min(6,Math.max(1,availableParallelism()-2),jobs.length);
  await Promise.all(Array.from({length:workers}, async () => {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const {size,blade} = job;
      const row = await new Promise<Row>((resolve,reject) => {
        const worker = fork(fileURLToPath(import.meta.url),[String(size),String(blade)]);
        worker.once('message',msg => resolve(msg as Row));
        worker.once('error',reject);
        worker.once('exit',code => reject(new Error(`Wheel measurement stopped at size ${size}, blade ${blade} (exit ${code})`)));
      });
      rates[row.size][row.blade] = row.rates;
      console.log('Measured wheel size',row.size,'blade',row.blade);
    }
  }));
  // Keep the measured off-grid campaign and event wheels alongside the regular grid.
  const samples: { size: number; blade: number; fraction: number; pace: number; rate: number }[] = previous?.samples ?? [];
  if (!extend) {
    for (const point of samples) point.rate = measureWheelOutlet(point.size, point.blade, point.fraction, point.pace);
  }
  writeFileSync(destination,JSON.stringify({sizes,paces,fractions,rates,samples})+'\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [sizeArg,bladeArg,fractionArg,paceArg] = process.argv.slice(2);
  if (sizeArg === '--service') {
    const [motor,size,blade,boost,pace,gear] = process.argv.slice(3).map(Number);
    if (![motor,size,blade,boost,pace].every(Number.isFinite)) throw Error('Use --service MOTOR SIZE BLADE BOOST PACE [GEAR]');
    const door = {motor,size,blade,gear:gear ?? 1,flywheel:0};
    const speed = doorSpeed(door, gear === undefined ? 0 : fit.wheel.crankTurnsPerSecond, boost);
    const fraction = speed / ratedAngularSpeed(blade,radiusAt(size,preferred.radius));
    console.log(JSON.stringify({motor,size,blade,boost,pace,gear,rate:measureWheelOutlet(size,blade,fraction,pace,wheelTuning.campaignTurbineWings)}));
  } else if (!sizeArg || sizeArg === '--extend') {
    await bake(sizeArg === '--extend');
  } else {
    const size = Number(sizeArg), blade = Number(bladeArg);
    if (fractionArg !== undefined) console.log(measureWheelOutlet(size,blade,Number(fractionArg),Number(paceArg ?? 1)));
    else {
      const row: Row = {size,blade,rates:paces.map(pace=>fractions.map(f=>measureWheelOutlet(size,blade,f,pace)))};
      if (process.send) process.send(row);
      else console.log(JSON.stringify(row));
    }
  }
}
