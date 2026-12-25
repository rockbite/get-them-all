import { Color, InstancedMesh, MeshStandardNodeMaterial, Matrix4, Quaternion, SphereGeometry, Vector3, type Node } from 'three/webgpu';
import { parkColors as C } from './ParkGeometry';

const capacity = 220;
interface Puff { life: number; span: number; x: number; y: number; z: number; vx: number; vy: number; vz: number;
  size: number; gravity: number; flat: boolean; spin: number; floor: number }
const party = [C.orange, C.butter, 0xffffff, C.teal, C.coral, C.orange, C.rose, C.ivory];

/** Little clay balls for dust, steam and confetti. One instanced draw, fixed pool, nothing when idle. */
export class ParkPuffs {
  readonly mesh: InstancedMesh;
  private readonly puffs: Puff[] = Array.from({ length: capacity }, () => ({ life: 0, span: 1, x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0, size: 0, gravity: 0, flat: false, spin: 0, floor: 0 }));
  private readonly tints = Array.from({ length: capacity }, () => new Color());
  private next = 0;
  private seed = 1;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();
  private readonly axis = new Vector3(.6, .5, .62).normalize();
  private readonly reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  constructor(output: Node) {
    const material = new MeshStandardNodeMaterial({ color: 0xffffff, roughness: .85 });
    material.outputNode = output;
    this.mesh = new InstancedMesh(new SphereGeometry(1, 12, 9), material, capacity);
    this.mesh.setColorAt(0, new Color(1, 1, 1));
    this.mesh.frustumCulled = false; this.mesh.visible = false;
  }

  private random() { this.seed = Math.imul(this.seed ^ this.seed >>> 15, 0x2c1b3c6d) + 0x6d2b79f5 | 0; return (this.seed >>> 0) / 4294967296; }

  private spawn(color: number) {
    const i = this.next; this.next = (i + 1) % capacity;
    this.tints[i].set(color);
    return this.puffs[i];
  }

  /** A soft ring of dust rolling out from an impact. */
  dust(x: number, y: number, z: number, radius: number, count = 7, color = 0xfff3e0) {
    if (this.reduced) return;
    const turn = this.random() * 6;
    for (let i = 0; i < count; i++) {
      const p = this.spawn(color), a = turn + i / count * Math.PI * 2, speed = 1 + this.random() * .7;
      p.x = x + Math.sin(a) * radius * .7; p.z = z + Math.cos(a) * radius * .7; p.y = p.floor = y;
      p.vx = Math.sin(a) * speed; p.vz = Math.cos(a) * speed; p.vy = .5 + this.random() * .5;
      p.size = .1 + this.random() * .1; p.life = p.span = .42 + this.random() * .22; p.gravity = 1.2; p.flat = false;
    }
  }

  steam(x: number, y: number, z: number) {
    if (this.reduced) return;
    const p = this.spawn(0xfffaf2);
    p.x = x; p.y = y; p.z = z; p.floor = 0; p.vx = .12 + this.random() * .2; p.vz = -.1; p.vy = .75;
    p.size = .15 + this.random() * .09; p.life = p.span = 1.5; p.gravity = -.1; p.flat = false;
  }

  confetti(x: number, y: number, z: number, count: number, power = 1) {
    if (this.reduced) return;
    for (let i = 0; i < count; i++) {
      const p = this.spawn(party[i % party.length]), a = i * 2.39996, speed = (.7 + this.random() * 2.1) * power;
      p.x = x; p.y = y; p.z = z; p.floor = .05; p.vx = Math.sin(a) * speed; p.vz = Math.cos(a) * speed;
      p.vy = (4.2 + this.random() * 3.2) * power; p.size = .075 + this.random() * .055;
      p.life = p.span = 1.5 + this.random() * .8; p.gravity = 8.5; p.flat = i % 3 !== 0; p.spin = 5 + this.random() * 9;
    }
  }

  update(dt: number) {
    let count = 0;
    for (let i = 0; i < capacity; i++) {
      const p = this.puffs[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) continue;
      const drag = Math.exp(-dt * (p.flat ? 1.9 : 1.4));
      p.vx *= drag; p.vz *= drag; p.vy = (p.vy - p.gravity * dt) * (p.flat && p.vy < 0 ? Math.exp(-dt * 3) : 1);
      p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt;
      if (p.y < p.floor) { p.y = p.floor; p.vy *= -.35; p.vx *= .6; p.vz *= .6; }
      const t = 1 - p.life / p.span, grow = Math.min(1, t * 7) * (1 - Math.max(0, (t - .45) / .55) ** 2), s = p.size * grow;
      this.rotation.setFromAxisAngle(this.axis, p.flat ? p.life * p.spin : 0);
      this.matrix.compose(this.position.set(p.x, p.y + s, p.z), this.rotation, this.scale.set(s, p.flat ? s * .28 : s, s));
      this.mesh.setMatrixAt(count, this.matrix); this.mesh.setColorAt(count++, this.tints[i]);
    }
    this.mesh.count = count; this.mesh.visible = count > 0;
    if (count) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; }
  }

  clear() { for (const p of this.puffs) p.life = 0; this.mesh.visible = false; }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as MeshStandardNodeMaterial).dispose(); this.mesh.dispose(); }
}
