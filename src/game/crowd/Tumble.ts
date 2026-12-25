import { Quaternion, Vector3 } from 'three/webgpu';
import { EXIT_ANGLE, type GateContact, type GroundPoint } from '../gate/GateContact';

const up = new Vector3(0, 1, 0);
const axis = new Vector3(), horizontalAxis = new Vector3(), delta = new Quaternion();
export type FallState = 'flying' | 'sliding' | 'lying' | 'gettingUp';

/** One rigid body, with a procedural flail and a timed return to walking. */
export class Tumble {
  state: FallState = 'flying';
  readonly rotation = new Quaternion();
  readonly previousRotation = new Quaternion();
  readonly upright = new Quaternion();
  private readonly prone = new Quaternion();
  private readonly recoveryStart = new Quaternion();
  private readonly spin = new Vector3();
  private readonly velocity = new Vector3();
  private time = 0;
  private bounces = 0;
  get landed() { return this.bounces > 0; }
  private lieTime = 0;
  get recoveryYaw() { return 2 * Math.atan2(this.upright.y, this.upright.w); }
  flail = 1;
  pose = 0;
  phase = 0;
  y = 0;
  previousY = 0;

  constructor(p: GroundPoint, vx: number, vz: number, yaw: number, tipSpeed: number, pivot: number,
    phase: number, random: () => number) {
    this.launch(p, vx, vz, yaw, tipSpeed, pivot, phase, random);
  }

  launch(p: GroundPoint, vx: number, vz: number, yaw: number, tipSpeed: number, pivot: number,
    phase: number, random: () => number) {
    this.time = this.bounces = this.pose = 0;
    this.flail = 1;
    this.state = 'flying';
    const fan = (random() * 2 - 1) * 70 * Math.PI / 180;
    const speedIn = Math.hypot(vx, vz) || 1;
    const forwardX = Math.cos(EXIT_ANGLE), forwardZ = Math.sin(EXIT_ANGLE);
    let dx = .75 * Math.cos(EXIT_ANGLE + fan) + .25 * vx / speedIn;
    let dz = .75 * Math.sin(EXIT_ANGLE + fan) + .25 * vz / speedIn;
    const forward = dx * forwardX + dz * forwardZ;
    if (forward < .35) { dx += (.35 - forward) * forwardX; dz += (.35 - forward) * forwardZ; }
    const radial = Math.hypot(p.x, p.z) || 1;
    const outward = Math.max(0, .2 - (dx * p.x + dz * p.z) / radial) * 1.6;
    const bearing = Math.atan2(dx + outward * p.x / radial, dz + outward * p.z / radial);
    const reach = Math.min(50, Math.max(2, .30 * tipSpeed * (.80 + .35 * random())));
    const angle = (22 + 8 * random()) * Math.PI / 180;
    const speed = Math.sqrt(.85 * 16 * reach / Math.sin(2 * angle));
    const horizontal = speed * Math.cos(angle);
    this.velocity.set(horizontal * Math.sin(bearing), speed * Math.sin(angle), horizontal * Math.cos(bearing));
    const sign = random() < .15 ? -1 : 1;
    const jitter = .8 * (random() - .5);
    this.spin.set(sign * Math.cos(bearing) + jitter * Math.sin(bearing),
      random() - .5, -sign * Math.sin(bearing) + jitter * Math.cos(bearing)).normalize();
    const airTime = Math.max(.35, 2 * this.velocity.y / 16);
    this.spin.multiplyScalar(Math.min(9, Math.max(2.5, (3.5 + 4 * random()) / airTime)));
    this.rotation.setFromAxisAngle(up, yaw);
    this.upright.setFromAxisAngle(up, bearing + Math.PI);
    this.previousRotation.copy(this.rotation);
    this.y = this.previousY = pivot;
    this.phase = phase;
    this.lieTime = .35 + .60 * random();
  }

  step(p: GroundPoint, gate: GateContact, pivot: number, dt: number) {
    this.previousY = this.y;
    this.previousRotation.copy(this.rotation);
    this.time += dt;
    const scale = pivot / .70;
    if (this.state === 'flying') {
      this.velocity.y -= 16 * dt;
      this.y += this.velocity.y * dt;
      p.x += this.velocity.x * dt;
      p.z += this.velocity.z * dt;
      const rate = this.spin.length();
      this.rotation.premultiply(delta.setFromAxisAngle(axis.copy(this.spin).normalize(), rate * dt)).normalize();
      const floor = scale * (.21 + .49 * Math.abs(axis.copy(up).applyQuaternion(this.rotation).y));
      this.phase += dt * 16;
      this.pose = Math.min(1, this.pose + 8 * dt);
      if (this.velocity.y < 0 && this.y <= floor) {
        this.y = floor;
        this.velocity.multiplyScalar(.60);
        this.velocity.y *= -.32 / .60;
        this.spin.multiplyScalar(.45);
        if (++this.bounces > 2 || this.velocity.y < 1.6) {
          this.state = 'sliding';
          this.time = 0;
          this.velocity.y = 0;
          // Flatten the current body-up vector onto the floor, preserving its twist.
          const top = axis.copy(up).applyQuaternion(this.rotation);
          const flat = horizontalAxis.set(top.x, 0, top.z);
          if (flat.lengthSq() < .0001) flat.set(Math.sin(this.phase), 0, Math.cos(this.phase));
          this.prone.copy(this.rotation).premultiply(delta.setFromUnitVectors(top, flat.normalize()));
        }
      }
    } else if (this.state === 'gettingUp') {
      const t = Math.min(1, this.time / .42);
      const k = t * t * (3 - 2 * t);
      this.rotation.slerpQuaternions(this.recoveryStart, this.upright, k);
      this.y = (.21 + .49 * k) * scale;
      this.pose = .55 * (1 - k);
      this.flail = 0;
      if (t === 1) return true;
    } else {
      this.velocity.multiplyScalar(Math.exp(-4.5 * dt));
      p.x += this.velocity.x * dt;
      p.z += this.velocity.z * dt;
      this.rotation.slerp(this.prone, 1 - Math.exp(-9 * dt));
      this.y += (.21 * scale - this.y) * (1 - Math.exp(-10 * dt));
      this.flail = Math.max(0, this.flail - 2 * dt);
      this.pose = Math.max(.55, this.pose - dt * 2);
      this.phase += dt * 8 * this.flail;
      if (this.state === 'sliding' && this.time > .25 && this.velocity.lengthSq() < .06) {
        this.state = 'lying';
        this.time = 0;
      } else if (this.state === 'lying' && this.time >= this.lieTime) {
        this.state = 'gettingUp';
        this.recoveryStart.copy(this.rotation);
        this.time = 0;
      }
    }
    // Flyers stay in the exit lobby once admitted, including during recovery.
    const radius = Math.hypot(p.x, p.z) || 1;
    if (radius < gate.radius + .35) {
      const x = p.x / radius, z = p.z / radius;
      p.x = x * (gate.radius + .35); p.z = z * (gate.radius + .35);
      const inward = Math.min(0, this.velocity.x * x + this.velocity.z * z);
      this.velocity.x -= 1.35 * inward * x; this.velocity.z -= 1.35 * inward * z;
    }
    if (this.y - .21 * scale < gate.height) gate.wallsAt(p, .22);
    return false;
  }
}
