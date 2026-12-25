import { Gate } from '../Gate';
import { DoorTraffic, type Walker } from '../crowd/DoorTraffic';
import { ENTRY_ANGLE } from '../gate/GateContact';
import { referenceSettings, type SceneSettings } from '../settings';
import { parkLayout } from './ParkCatalog';
import type { ParkVisitor } from './ParkTypes';

/** Rotate the original doorway so its entrance meets the park's return lane. */
export const parkGateYaw = ENTRY_ANGLE + Math.PI / 2;
const c = Math.cos(parkGateYaw), s = Math.sin(parkGateYaw);

export interface ParkDivider {
  x: number; endZ: number; height: number; thickness: number; bevel: number;
  jointX: number; jointZ: number;
}

export interface ParkWall {
  x: number; z: number; endX: number; endZ: number; thickness: number;
}

/** Park routing hands actual bodies to Everybody Through's unchanged door/crowd simulation. */
export class ParkGate {
  readonly door = new Gate();
  readonly traffic = new DoorTraffic();
  readonly divider: Readonly<ParkDivider>;
  readonly rightWall: Readonly<ParkWall>;
  passes = 0;
  private readonly pivot: number;

  constructor(settings: SceneSettings = referenceSettings) {
    this.pivot = (.335 * settings.legLength + .565 * settings.bodyHeight + .45 * settings.headSize - .104) / 2;
    // Keep the authored door, materials, collisions and stock hand drive. Only its footprint,
    // orientation and the long campaign facade are adapted to the park's existing return lane.
    const base = { ...settings, radius: parkLayout.gateRadius, offsetX: 0, offsetZ: 0, wallLength: .25 };
    this.door.apply(base);
    this.door.setUpgrades({ gear: 0, motor: 0, blade: 0, size: 0, flywheel: 0 }, base, true);
    // Continue the source facade past the widest park camera view on the right.
    this.door.setFacadeLengths(1.25, 32);
    // Continue the actual left facade joint: art and navigation share this physical attachment.
    const wall = this.door.contact.movementLayout().walls[2];
    const x = wall.x + Math.cos(wall.angle) * (wall.length - wall.bevel);
    const z = wall.z + Math.sin(wall.angle) * (wall.length - wall.bevel);
    this.divider = { x: parkLayout.gate.x + c * x + s * z,
      endZ: parkLayout.gate.z - s * x + c * z + wall.thickness / 2,
      jointX: parkLayout.gate.x + c * wall.x + s * wall.z,
      jointZ: parkLayout.gate.z - s * wall.x + c * wall.z,
      height: wall.height, thickness: wall.thickness, bevel: wall.bevel };
    const right = this.door.contact.movementLayout().walls[3];
    const endX = right.x + Math.cos(right.angle) * right.length;
    const endZ = right.z + Math.sin(right.angle) * right.length;
    this.rightWall = { x: parkLayout.gate.x + c * right.x + s * right.z,
      z: parkLayout.gate.z - s * right.x + c * right.z,
      endX: parkLayout.gate.x + c * endX + s * endZ,
      endZ: parkLayout.gate.z - s * endX + c * endZ, thickness: right.thickness };
    this.traffic.onAdmission = () => { this.passes++; };
  }

  crank(delta: number, seconds: number) {
    if (!Number.isFinite(delta) || !Number.isFinite(seconds) || seconds < 0) throw Error('Invalid park gate input');
    this.door.crank(delta, seconds);
    return delta > 0;
  }

  prepareIntake() { this.traffic.prepareWheelIntake(this.door); }

  enter(v: ParkVisitor) {
    const dx = v.x - parkLayout.gate.x, dz = v.z - parkLayout.gate.z;
    const p = this.traffic.tryEnterWheel(v.id, c * dx - s * dz, s * dx + c * dz,
      0, 0, v.animationTime, v.yaw + Math.PI - parkGateYaw);
    if (!p) return false;
    v.phase = 'gate'; v.pathCount = v.pathIndex = 0;
    return true;
  }

  update(dt: number, visitors: readonly ParkVisitor[], onLeave: (visitor: ParkVisitor) => void) {
    let remaining = dt;
    // Use the source door's 60 Hz collision steps even when the park receives a slower frame.
    while (remaining > 1e-8) {
      const step = Math.min(remaining, 1 / 60);
      this.door.update(step, this.traffic.load);
      this.traffic.step(this.door, step, this.pivot, this.door.radius + 12);
      remaining -= step;
      for (const p of this.traffic.people) {
        if (p.retired) continue;
        const v = visitors[p.station];
        if (!v) { this.retire(p); continue; }
        v.x = parkLayout.gate.x + c * p.x + s * p.z;
        v.z = parkLayout.gate.z - s * p.x + c * p.z;
        v.y = p.tumble ? p.tumble.y - this.pivot : p.floorY;
        v.gateFall = p.tumble;
        v.yaw = p.yaw + parkGateYaw - Math.PI;
        v.walking = p.gaitSpeed > .05;
        v.gateGaitSpeed = p.gaitSpeed;
        v.animation = v.walking ? 'walk' : 'idle';
        v.animationTime = p.phase;
        if (p.state === 'leaving' && !p.tumble && Math.hypot(p.x, p.z) > this.door.radius + .7) {
          // Hand back at the physical exit, without snapping, fading or spawning a new visitor.
          this.retire(p); onLeave(v);
        }
      }
    }
  }

  private retire(p: Walker) { p.retired = true; this.traffic.liveWalkers--; }

  trimPopulation(count: number) {
    for (const p of this.traffic.people) if (!p.retired && p.station >= count) this.retire(p);
  }

  get inFlight() { return this.traffic.liveWalkers; }
  destroy() { this.door.dispose(); }
}
