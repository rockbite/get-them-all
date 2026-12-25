/** Headless diagnostic for the sparse entrance, shared by the offline lookup and table bake. */
import { doorCrowd } from '../Crowd';
import { Gate } from '../Gate';
import { DoorTraffic } from './DoorTraffic';
import { doorHardCaps } from '../economy/types';
import { balance, motorTip, radiusAt } from '../UpgradeCatalog';
import { bladeProfiles, ratedAngularSpeed } from '../gate/BladeProfile';
import settings from '../preferred.json';

export const tick = 1 / 60;
export const warmSeconds = 8, windowSeconds = 30, restAngles = 3, restWarmFactor = 2;

function doorAt(blade: number, size: number) {
  const gate = new Gate();
  gate.apply(settings);
  gate.setUpgrades({ gear: doorHardCaps.gear, flywheel: 0, motor: 0, size, blade }, settings, true);
  return gate;
}

/** The speeds one cell is measured at, in rad/s. */
export function sampleSpeeds(blade: number, size: number) {
  const gate = doorAt(blade, size);
  const speeds = new Set([0, gate.normalCrankRating]);
  const lever = Math.max(.5, Math.min(balance.motorRefRadius, gate.radius - .05));
  const limit = ratedAngularSpeed(blade, gate.radius);
  for (let motor = 1; motor <= doorHardCaps.motor; motor++) speeds.add(Math.min(limit, motorTip(motor) / lever));
  gate.dispose();
  return [...speeds].sort((a, b) => a - b);
}

/** One door and one crowd: `warm` seconds to fill, then `window` seconds counted. */
function run(blade: number, size: number, speed: number, warm: number, window: number, restAngle?: number) {
  const gate = doorAt(blade, size);
  if (restAngle !== undefined) gate.angle = gate.previousAngle = restAngle;
  const traffic = new DoorTraffic();
  let admitted = 0;
  traffic.onAdmission = () => { admitted++; };
  const crowd = doorCrowd(gate.radius);
  // The capacity probe also measures shaft speeds attainable with an installed flywheel.
  const drive = Math.max(1, speed / gate.normalCrankRating);
  const crank = speed * tick * balance.gearRatios[doorHardCaps.gear];
  const warmTicks = Math.round(warm / tick), ticks = Math.round(window / tick);
  let approaching = 0, waiting = 0, startAngle = 0;
  for (let i = 0; i < warmTicks + ticks; i++) {
    if (i === warmTicks) {
      admitted = 0;
      startAngle = gate.angle;
    }
    gate.crank(crank, tick);
    gate.update(tick, traffic.load, drive);
    const room = crowd - traffic.approaching;
    if (room > 0) traffic.resize(traffic.people.length + room, gate.radius, gate.radius + 4);
    traffic.step(gate, tick, .5, gate.radius + 12);
    if (i >= warmTicks) {
      approaching += traffic.approaching;
      waiting += traffic.waitingFigures;
    }
  }
  const turned = gate.angle - startAngle, wanted = speed * ticks * tick;
  gate.dispose();
  if (Math.abs(turned - wanted) > 1e-6 * (1 + wanted)) {
    throw new Error(`blade ${blade}, size ${size}: the door turned ${turned} rad where ${wanted} was asked`);
  }
  if (approaching < .99 * crowd * ticks) {
    throw new Error(`blade ${blade}, size ${size}: the crowd averaged ${approaching / ticks}, short of its budget of ${crowd}`);
  }
  return { perSecond: admitted / (ticks * tick), waiting: waiting / ticks };
}

/**
 * Walkers admitted per second by a door held at `speed` rad/s with the entrance kept full, and
 * the mean number still waiting outside the ring.
 */
export function measure(blade: number, size: number, speed: number, warm = warmSeconds, window = windowSeconds) {
  const fill = warm * radiusAt(size, 1);
  if (speed > 0) {
    const turn = 2 * Math.PI / speed;
    return run(blade, size, speed, Math.max(fill, .75 * turn), turn * Math.max(1, Math.ceil(window / turn)));
  }
  const mean = { perSecond: 0, waiting: 0 };
  for (let k = 0; k < restAngles; k++) {
    const part = run(blade, size, 0, restWarmFactor * fill, fill, k * 2 * Math.PI / (bladeProfiles[blade].count * restAngles));
    mean.perSecond += part.perSecond / restAngles;
    mean.waiting += part.waiting / restAngles;
  }
  return mean;
}
