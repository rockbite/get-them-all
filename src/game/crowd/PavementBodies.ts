import { wrapAngle } from '../gate/GateContact';
import { advanceWalkPhase, FULL_STRIDE_SPEED } from './bakedWalk';

/** Fixed-tick ground positions, independent of when the renderer samples the crowd. */
export class PavementBody {
  x = 0; z = 0; y = 0; previousX = 0; previousZ = 0; previousY = 0;
  goalX = 0; goalZ = 0; stride = 0;
  phase = 0; endPhase = 0; speed = 0; yaw = 0; previousYaw = 0; vx = 0; vz = 0;
  gaitSpeed = 0; previousGaitSpeed = 0;
  fixed = false; atDoor = false;
  sleeping = false; quietSeconds = 0; targetX = 0; targetZ = 0;
  directX = Infinity; directZ = Infinity; directGoalX = 0; directGoalZ = 0;
  waypoint = false; routing = false; waypointTravel = 0; wayX = 0; wayZ = 0;
  streetRoute?: boolean;
  index = -1;

  measureStep(dt: number) {
    this.phase = this.endPhase;
    this.speed = Math.hypot(this.x-this.previousX,this.y-this.previousY,this.z-this.previousZ)/dt;
    // A brief shoulder contact pauses the stride phase. Settle the limbs into
    // idle over a tenth of a second instead of snapping between poses.
    this.previousGaitSpeed = this.gaitSpeed;
    const gaitChange = Math.min(FULL_STRIDE_SPEED, this.speed) - this.gaitSpeed;
    const maxChange = FULL_STRIDE_SPEED * dt / .1;
    this.gaitSpeed += Math.max(-maxChange, Math.min(maxChange, gaitChange));
    const dx = this.x-this.previousX, dz = this.z-this.previousZ;
    this.vx = dx/dt; this.vz = dz/dt;
    this.previousYaw = this.yaw;
    if (this.speed > .08 && dx*dx+dz*dz > 1e-9) {
      this.yaw += wrapAngle(Math.atan2(-dx,-dz)-this.yaw)*Math.min(1,14*dt);
    }
    this.endPhase = advanceWalkPhase(this.phase,this.speed,dt);
  }
}

// Matches the packed campaign solver's DIAMETER in native/approach.rs.
export const walkerDiameter = .44;
const pitch = .49;

/** Predict the step towards the route, then separate nearby bodies on the pavement. */
export class PavementBodies {
  private readonly bodies: PavementBody[] = [];
  private readonly indexed: PavementBody[] = [];
  private readonly obstacles: PavementBody[] = [];
  private readonly added: PavementBody[] = [];
  private obstacleCount = 0;

  resetObstacles() { this.obstacleCount = 0; }

  obstacle(x: number, z: number) {
    const b = this.obstacles[this.obstacleCount++] ?? new PavementBody();
    this.obstacles[this.obstacleCount-1] = b;
    b.fixed = true;
    b.x = b.previousX = x; b.z = b.previousZ = z;
  }
  private heads = new Int32Array(512);
  private cellX = new Int32Array(256);
  private cellZ = new Int32Array(256);
  private touched = new Uint8Array(256);
  private left = 0; private top = 0; private width = 0; private height = 0;
  private lastLip = 0;
  private searchMargin = .15;
  private next = new Int32Array(256);
  private pairs = new Int32Array(4096);
  private normals = new Float32Array(4096);
  private gaps = new Float32Array(2048);

  private readonly cellSize=.8;

  add(b: PavementBody, x: number, z: number) {
    b.x = b.previousX = b.goalX = x;
    b.z = b.previousZ = b.goalZ = z;
    b.directX = Infinity;
    b.streetRoute = undefined;
    b.sleeping = false; b.quietSeconds = 0; b.targetX = x; b.targetZ = z;
    b.atDoor = b.routing = b.waypoint = false; b.waypointTravel = 0;
    b.index = this.bodies.length;
    this.bodies.push(b);
    this.added.push(b);
  }

  private ensureCapacity(required: number) {
    if (required > this.next.length) {
      this.indexed.length = 0;
      this.next = new Int32Array(2 ** Math.ceil(Math.log2(required)));
      this.cellX = new Int32Array(this.next.length);
      this.cellZ = new Int32Array(this.next.length);
      this.touched = new Uint8Array(this.next.length);
    }
  }

  remove(b: PavementBody) {
    const last = this.bodies.pop()!;
    if (b !== last) { this.bodies[b.index] = last; last.index = b.index; }
    b.index = -1;
  }

  roomAt(x: number, z: number, previousX = x, previousZ = z, spacing = .445) {
    const distanceSq = spacing*spacing;
    for (const b of this.added) {
      const d = (b.x-x)**2 + (b.z-z)**2;
      if (b.index >= 0 && d < distanceSq && (x === previousX && z === previousZ ||
        d < (b.x-previousX)**2+(b.z-previousZ)**2)) return false;
    }
    if (!this.indexed.length) return true;
    const cellSize=this.cellSize;
    const reach = spacing+this.searchMargin;
    const left=Math.max(this.left, Math.floor((x-reach)/cellSize));
    const right=Math.min(this.left+this.width-1, Math.floor((x+reach)/cellSize));
    const top=Math.max(this.top, Math.floor((z-reach)/cellSize));
    const bottom=Math.min(this.top+this.height-1, Math.floor((z+reach)/cellSize));
    for (let cx=left; cx<=right; cx++) for (let cz=top; cz<=bottom; cz++) {
      for (let j=this.heads[(cz-this.top)*this.width+cx-this.left]; j>=0; j=this.next[j]) {
        const b = this.indexed[j];
        if (b.index < 0) continue;
        const distance = (b.x-x)**2+(b.z-z)**2;
        if (distance < distanceSq && (x === previousX && z === previousZ ||
          distance < (b.x-previousX)**2+(b.z-previousZ)**2)) return false;
      }
    }
    return true;
  }

  /** Nearby walkers keep a shoulder width along their separating normal.
   * A pair can translate together at full pace, including an entire moving row. */
  private contacts() {
    if (!this.bodies.length) return 0;
    const cellSize=this.cellSize;
    let left=Infinity, right=-Infinity, top=Infinity, bottom=-Infinity;
    for (let i=0;i<this.bodies.length;i++) {
      const b=this.bodies[i], x=Math.floor(b.previousX/cellSize), z=Math.floor(b.previousZ/cellSize);
      this.cellX[i]=x; this.cellZ[i]=z;
      left=Math.min(left,x); right=Math.max(right,x);
      top=Math.min(top,z); bottom=Math.max(bottom,z);
    }
    // One empty border cell makes the nine neighbouring runs contiguous lookups.
    this.left=left-1; this.top=top-1; this.width=right-left+3; this.height=bottom-top+3;
    const cells=this.width*this.height;
    if (cells>this.heads.length) this.heads=new Int32Array(2**Math.ceil(Math.log2(cells)));
    this.heads.fill(-1,0,cells);
    let used = 0;
    for (let i=0; i<this.bodies.length; i++) {
      const b = this.bodies[i], slot=(this.cellZ[i]-this.top)*this.width+this.cellX[i]-this.left;
      this.indexed[i] = b;
      for (let x=-1; x<=1; x++) for (let z=-1; z<=1; z++) {
        for (let j=this.heads[slot+x+z*this.width]; j>=0; j=this.next[j]) {
          const q=this.bodies[j];
          if (b.fixed && q.fixed) continue;
          const dx=b.previousX-q.previousX, dz=b.previousZ-q.previousZ;
          const d2=dx*dx+dz*dz, reach=pitch+b.stride+q.stride;
          if (d2>=reach*reach) continue;
          if (b.sleeping && q.sleeping) continue;
          // A moving neighbour can immediately open a place or push on the
          // row. Wake the resting body before resolving that shared contact.
          if (b.sleeping && (q.speed>.1 || q.fixed)) { b.sleeping=false; b.quietSeconds=0; }
          if (q.sleeping && (b.speed>.1 || b.fixed)) { q.sleeping=false; q.quietSeconds=0; }
          if (used===this.pairs.length) {
            const pairs=new Int32Array(used*2), normals=new Float32Array(used*2);
            pairs.set(this.pairs); normals.set(this.normals);
            this.pairs=pairs; this.normals=normals;
            const gaps=new Float32Array(used);
            gaps.set(this.gaps); this.gaps=gaps;
          }
          const d=Math.sqrt(d2);
          this.gaps[used/2]=d-.444;
          this.pairs[used]=i; this.pairs[used+1]=j;
          this.normals[used]=d>1e-8 ? dx/d : Math.cos(i+j);
          this.normals[used+1]=d>1e-8 ? dz/d : Math.sin(i+j);
          used+=2;
        }
      }
      this.next[i]=this.heads[slot]; this.heads[slot]=i;
    }
    return used;
  }

  /** A walker can slow down at contact without losing the velocity it shares
   * with its neighbour. Remove only the inward part that would overlap them. */
  private stopAtContact(used:number) {
    for (let pass=0; pass<6; pass++) {
      let worst=0;
      for (let k=0; k<used; k+=2) {
        const b=this.bodies[this.pairs[k]], q=this.bodies[this.pairs[k+1]];
        const nx=this.normals[k], nz=this.normals[k+1];
        const first=(b.x-b.previousX)*nx+(b.z-b.previousZ)*nz;
        const second=(q.x-q.previousX)*nx+(q.z-q.previousZ)*nz;
        const overlap=second-first-Math.max(0,this.gaps[k/2]);
        if (overlap<=.0002) continue;
        const closing=Math.max(0,-first)+Math.max(0,second);
        worst=Math.max(worst,overlap);
        const stop=Math.min(1,overlap/closing);
        if (first<0) { b.x-=first*stop*nx; b.z-=first*stop*nz; }
        if (second>0) { q.x-=second*stop*nx; q.z-=second*stop*nz; }
      }
      if (worst<.001) break;
    }
  }

  step(dt: number, lip: number, constrain: (b: PavementBody) => void) {
    this.searchMargin=.15;
    for (const b of this.bodies) {
      this.searchMargin=Math.max(this.searchMargin,b.stride);
      if (lip > this.lastLip) {
        const r = Math.hypot(b.x, b.z);
        if (r < lip && r > 0) { b.x *= lip/r; b.z *= lip/r; }
      }
      b.previousX = b.x; b.previousZ = b.z; b.previousY = b.y; b.y = 0;
      if (b.sleeping) continue;
      const dx = b.goalX - b.x, dz = b.goalZ - b.z;
      const distance = Math.sqrt(dx*dx+dz*dz);
      const t = distance > b.stride ? b.stride / distance : 1;
      const ease = Math.min(1,5*dt);
      b.x += b.vx*dt*(1-ease) + dx*t*ease;
      b.z += b.vz*dt*(1-ease) + dz*t*ease;
    }
    this.lastLip = lip;
    this.added.length = 0;
    const moving = this.bodies.length;
    for (let i=0; i<this.obstacleCount; i++) this.bodies.push(this.obstacles[i]);
    this.ensureCapacity(this.bodies.length);
    this.indexed.length = this.bodies.length;
    const used=this.contacts();
    this.touched.fill(1,0,moving);
    for (let pass=0; pass<6; pass++) {
      let penetration=0;
      for (let k=0; k<used; k+=2) {
        const b=this.bodies[this.pairs[k]], q=this.bodies[this.pairs[k+1]];
        const nx=this.normals[k], nz=this.normals[k+1];
        const gap=pitch - ((b.x-q.x)*nx + (b.z-q.z)*nz);
        if (gap<=.0001) continue;
        penetration=Math.max(penetration,gap);
        const share=b.fixed || b.sleeping ? 0 : q.fixed || q.sleeping ? 1 : b.atDoor===q.atDoor ? .5 : b.atDoor ? 0 : 1;
        if (share>0) {
          b.x+=gap*share*nx; b.z+=gap*share*nz;
          this.touched[this.pairs[k]]=1;
        }
        if (share<1) {
          q.x-=gap*(1-share)*nx; q.z-=gap*(1-share)*nz;
          this.touched[this.pairs[k+1]]=1;
        }
      }
      for (let i=0; i<moving; i++) {
        if (!this.touched[i] || this.bodies[i].sleeping) continue;
        this.touched[i]=0;
        const b=this.bodies[i], r2=b.x*b.x+b.z*b.z;
        if (r2<lip*lip && r2>0) { const scale=lip/Math.sqrt(r2); b.x*=scale; b.z*=scale; }
        constrain(b);
        const dx=b.x-b.previousX, dz=b.z-b.previousZ, d2=dx*dx+dz*dz;
        if (d2>b.stride*b.stride) {
          const scale=b.stride/Math.sqrt(d2);
          b.x=b.previousX+dx*scale; b.z=b.previousZ+dz*scale;
          this.touched[i]=1;
        }
      }
      if (penetration<.003) break;
    }
    this.stopAtContact(used);
    this.bodies.length = moving;
    for (const b of this.bodies) {
      if (b.sleeping) {
        b.phase=b.endPhase; b.previousYaw=b.yaw; b.vx=b.vz=b.speed=0;
        b.previousGaitSpeed=b.gaitSpeed=0;
      } else {
        b.measureStep(dt);
        b.quietSeconds = b.speed < .07 ? b.quietSeconds+dt : 0;
      }
    }
  }
}
