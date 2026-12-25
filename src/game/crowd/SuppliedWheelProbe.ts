import { Gate } from '../Gate';
import { DoorTraffic } from './DoorTraffic';
import { ENTRY_ANGLE } from '../gate/GateContact';
import { ratedAngularSpeed } from '../gate/BladeProfile';
import { balance } from '../UpgradeCatalog';
import { readSettings } from '../settings';
import preferred from '../preferred.json';

const topGear = balance.gearRatios.length - 1;
const dt = 1/60, pitch = .50;

export function measureWheelOutlet(size: number, blade: number, fraction: number, pace: number, turbineWings?: number) {
  const gate = new Gate(), traffic = new DoorTraffic();
  const settings = readSettings(preferred);
  gate.apply(settings);
  gate.setUpgrades({gear:topGear, motor:0, blade, size, flywheel:0},settings,true,1,turbineWings);
  traffic.setFacade(gate.wallAngle,settings.wallOffset);
  traffic.walkMultiplier = pace;
  const lip = gate.radius + gate.contact.wallHalfThickness + .24;
  const half = gate.entryHalfGap - Math.asin(.24/lip);
  const n = Math.max(1,Math.floor(2*half*lip/pitch));
  const speed = fraction*ratedAngularSpeed(blade,gate.radius);
  // The capacity probe also measures shaft speeds attainable with an installed flywheel.
  const drive = Math.max(1, speed / gate.normalCrankRating);
  const crank = speed*dt*balance.gearRatios[topGear];
  const walk = Math.min(9, 1.35*pace*4);
  const lanes = Array.from({length:n}, (_,i) => {
    const a = ENTRY_ANGLE + (2*(i+.5)/n-1)*half;
    return {x:lip*Math.cos(a), z:lip*Math.sin(a), vx:-walk*Math.cos(a), vz:-walk*Math.sin(a), next:0};
  });
  const period = 2*Math.PI/(speed || 1);
  const warm = Math.max(8, Math.min(120,period), gate.radius/(1.35*pace));
  const window = speed > 0 ? Math.ceil(12/period)*period : 15;
  let paid = 0;
  traffic.onAdmission = () => { paid++; };
  const warmTicks = Math.ceil(warm/dt), measuredTicks = Math.ceil(window/dt);
  // Continuously supplied pavement keeps the entrance at native full pressure.
  const near = Math.ceil(2.5*Math.PI*.5*((gate.radius+4)**2-gate.radius**2));
  for (let tick=0; tick<warmTicks+measuredTicks; tick++) {
    if (tick === warmTicks) paid = 0;
    gate.crank(crank,dt);
    gate.update(dt,traffic.load, drive);
    traffic.prepareWheelIntake(gate);
    for (let k=0; k<n; k++) {
      const lane = lanes[(k+tick)%n];
      if (tick < lane.next) continue;
      const phase = (tick*.412 + k*.573) % (Math.PI*2);
      if (traffic.tryEnterWheel(0,lane.x,lane.z,lane.vx,lane.vz,phase,Math.atan2(-lane.vx,-lane.vz))) {
        lane.next = tick + Math.ceil(pitch/walk/dt);
      }
    }
    traffic.step(gate,dt,.5,gate.radius+12,near);
  }
  gate.dispose();
  return Math.round(paid/(measuredTicks*dt)*100)/100;
}
