import { measureWheelOutlet } from '../../src/game/crowd/SuppliedWheelProbe';
import { doorSpeed } from '../../src/game/economy/DoorCapacity';
import { suppliedOutlet, suppliedWheelCapacity } from '../../src/game/economy/SuppliedWheelCapacity';
import { stockWheel, type DoorLevels } from '../../src/game/economy/types';
import { ratedAngularSpeed } from '../../src/game/gate/BladeProfile';
import { balance, radiusAt } from '../../src/game/UpgradeCatalog';
import preferred from '../../src/game/preferred.json';
import tuning from '../../src/game/data/wheel-flow.json';

export { suppliedWheelCapacity };
const turbineRates = new Map<string, number>();

export function campaignSuppliedWheelCapacity(door: DoorLevels, hand: number, motor: number, pace: number, parts = stockWheel) {
  const size = door.size + Math.log(parts.width) / Math.log(balance.doorRadiusGrowth);
  const speed = doorSpeed(door, hand, motor, parts.gear);
  const fraction = speed / ratedAngularSpeed(door.blade, radiusAt(size, preferred.radius));
  if (door.blade !== 5) return suppliedOutlet(size, door.blade, fraction, pace);
  const key = [size, fraction, pace].join('/');
  let rate = turbineRates.get(key);
  if (rate === undefined) {
    rate = measureWheelOutlet(size, door.blade, fraction, pace, tuning.campaignTurbineWings);
    turbineRates.set(key, rate);
  }
  return rate;
}
