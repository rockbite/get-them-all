import { entryPressureDepth } from './walkingPace';
import type { Gate } from '../Gate';
import { ENTRY_ANGLE, wrapAngle, type GroundPoint } from '../gate/GateContact';

const pitch = .44;
const entranceX = Math.cos(ENTRY_ANGLE), entranceZ = Math.sin(ENTRY_ANGLE);
const key = (x: number, z: number) => x * 65536 + z;

/** Transfers existing pavement bodies to door physics. The supplied-wheel
 * probe also uses a spacing index when it creates new bodies at the lip. */
export class WheelIntake {
  private readonly cells = new Map<number,GroundPoint[]>();
  private readonly spare: GroundPoint[][] = [];
  private gate!: Gate;
  private lip = 0;
  private halfGap = 0;
  private entryPlane = 0;
  private innerSquared = 0;
  private outerSquared = 0;
  private readonly probe = { x: 0, z: 0 };

  begin(gate: Gate) {
    this.gate = gate;
    this.lip = gate.radius + gate.contact.wallHalfThickness + pitch/2;
    this.halfGap = gate.entryHalfGap - Math.asin(pitch/(2*gate.radius));
    this.entryPlane = gate.radius*Math.cos(this.halfGap)-pitch;
    this.innerSquared = (gate.radius-1)**2;
    this.outerSquared = (this.lip+entryPressureDepth+pitch)**2;
    for (const bin of this.cells.values()) { bin.length = 0; this.spare.push(bin); }
    this.cells.clear();
  }

  include(p: GroundPoint) {
    // Only bodies within a shoulder of the open arc can block a handoff.
    if (p.x*entranceX + p.z*entranceZ < this.entryPlane) return;
    const r2 = p.x*p.x + p.z*p.z;
    if (r2 < this.innerSquared || r2 > this.outerSquared) return;
    const k = key(Math.floor(p.x/pitch),Math.floor(p.z/pitch));
    let bin = this.cells.get(k);
    if (!bin) this.cells.set(k,bin = this.spare.pop() ?? []);
    bin.push(p);
  }

  private room(x: number, z: number) {
    const cx = Math.floor(x/pitch), cz = Math.floor(z/pitch);
    for (let i=cx-1; i<=cx+1; i++) for (let j=cz-1; j<=cz+1; j++) {
      const bin = this.cells.get(key(i,j));
      if (bin) for (const p of bin) if ((x-p.x)**2+(z-p.z)**2 < pitch*pitch) return false;
    }
    return true;
  }

  acceptsApproach(x: number, z: number, bounded = false) {
    // A confined quay keeps walkers in its shoreline-aware solver until the door queue has room.
    const r2 = x*x + z*z;
    return r2 >= (this.lip-.02)**2 && r2 <= (this.lip+entryPressureDepth)**2 &&
      Math.abs(wrapAngle(Math.atan2(z,x)-ENTRY_ANGLE)) < this.halfGap && (!bounded || this.room(x,z));
  }

  accepts(x: number, z: number) {
    const gate = this.gate, radius = gate.radius, r = Math.hypot(x,z);
    const offset = Math.abs(wrapAngle(Math.atan2(z,x)-ENTRY_ANGLE));
    if (r < this.lip-.02 || r > this.lip+.16 || offset > this.halfGap) return false;
    const scale = radius/r, mouthX = x*scale, mouthZ = z*scale;
    if (!this.room(x,z) || !this.room(mouthX,mouthZ)) return false;
    this.probe.x = mouthX; this.probe.z = mouthZ;
    return !gate.contact.bladesAt(this.probe,pitch/2,gate.previousAngle,0,0);
  }
}
