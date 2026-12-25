import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage,
  Mesh, MeshBasicNodeMaterial, Vector3,
} from 'three/webgpu';
import type { SynthTone } from '../../../audio/CueCatalog';
import type { EventClassContext } from '../EventClass';

export type Impact = 'kick' | 'bite';
export const impactSounds = {
  kick: [
    { waveform: 'sine', fromHz: 112, toHz: 42, attackMs: 4, decayMs: 270, gain: .054, delayMs: 0 },
    { waveform: 'triangle', fromHz: 260, toHz: 101, decayMs: 105, gain: .029, delayMs: 1 },
    { waveform: 'sine', noise: true, fromHz: 1400, toHz: 310, decayMs: 180, gain: .020, delayMs: 12 },
  ],
  bite: [
    { waveform: 'sine', noise: true, fromHz: 2600, toHz: 980, attackMs: 2, decayMs: 70, gain: .032, delayMs: 0 },
    { waveform: 'triangle', fromHz: 485, toHz: 130, attackMs: 2, decayMs: 96, gain: .036, delayMs: 8 },
    { waveform: 'sine', fromHz: 130, toHz: 60, decayMs: 140, gain: .031, delayMs: 30 },
  ],
} as const satisfies Record<Impact, readonly SynthTone[]>;

const ochre = new Color(0xb17036), chalk = new Color(0xffdf92), dust = new Color(0xd99b60);
const ivory = new Color(0xffefbf);
const circle = Array.from({ length: 33 }, (_, i) => [Math.cos(i * Math.PI / 16), Math.sin(i * Math.PI / 16)]);
const duration = { kick: .46, bite: .24 };

/** Between stampedes the bite or kick marks one rider at a time. */
export class DinosaurImpact {
  private readonly geometry = new BufferGeometry();
  private readonly positions = new BufferAttribute(new Float32Array(336 * 3), 3).setUsage(DynamicDrawUsage);
  private readonly colors = new BufferAttribute(new Float32Array(336 * 3), 3).setUsage(DynamicDrawUsage);
  private readonly material = new MeshBasicNodeMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
  });
  readonly mesh = new Mesh(this.geometry, this.material);
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly screen = new Vector3();
  private count = 0;
  private age = 0;
  private kind: Impact = 'kick';

  constructor(private readonly ctx: EventClassContext) {
    this.geometry.setAttribute('position', this.positions);
    this.geometry.setAttribute('color', this.colors);
    this.geometry.setDrawRange(0, 0);
    this.material.outputNode = ctx.scene.output;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    ctx.scene.root.add(this.mesh);
  }

  show(kind: Impact, x: number, z: number, age: number) {
    if (age >= duration[kind]) return;
    this.kind = kind;
    this.age = age;
    this.mesh.position.set(x, kind === 'bite' ? .91 : .045, z);
    this.mesh.visible = true;
    // A small glint marks the exact catch. The rider and the jaw carry the rest of the action.
    this.material.depthTest = kind === 'kick';
    this.update(0);
    if (age < .20) {
      this.screen.copy(this.mesh.position).project(this.ctx.scene.camera);
      this.ctx.audio.play(impactSounds[kind], Math.max(-.75, Math.min(.75, this.screen.x * .65)), kind);
    }
  }

  update(dt: number) {
    if (!this.mesh.visible) return;
    this.age += dt;
    if (this.age >= duration[this.kind]) {
      this.mesh.visible = false;
      return;
    }
    const camera = this.ctx.scene.camera;
    camera.updateWorldMatrix(true, false);
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(camera.matrixWorld, 1);
    const t = this.age / duration[this.kind];
    this.material.opacity = Math.min(1, (1 - t) * 3);
    this.count = 0;
    if (this.kind === 'kick') this.kick(t);
    else this.bite(t);
    this.geometry.setDrawRange(0, this.count);
    for (const attribute of [this.positions, this.colors]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * 3);
      attribute.needsUpdate = true;
    }
  }

  private vertex(x: number, y: number, z: number, color: Color) {
    this.positions.setXYZ(this.count, x, y, z);
    this.colors.setXYZ(this.count++, color.r, color.g, color.b);
  }

  private face(x: number, y: number, z: number, dx: number, dy: number, color: Color) {
    this.vertex(x + this.right.x*dx + this.up.x*dy, y + this.right.y*dx + this.up.y*dy,
      z + this.right.z*dx + this.up.z*dy, color);
  }

  private ring(radius: number, width: number, y: number, color: Color) {
    for (let i = 0; i < 32; i++) {
      const [ax, az] = circle[i], [bx, bz] = circle[i + 1], inner = radius - width;
      this.vertex(ax*inner, y, az*inner, color); this.vertex(ax*radius, y, az*radius, color);
      this.vertex(bx*radius, y, bz*radius, color); this.vertex(bx*radius, y, bz*radius, color);
      this.vertex(bx*inner, y, bz*inner, color); this.vertex(ax*inner, y, az*inner, color);
    }
  }

  private kick(t: number) {
    const spread = 1 - (1 - t)**2;
    const radius = .20 + .80 * spread;
    this.ring(radius, .15 - .08*t, .025, ochre);

    // Faceted puffs rise off the shock ring and show a lit crown over their ochre undersides.
    for (let i = 0; i < 5; i++) {
      const angle = i * 2.4, distance = .16 + spread * (.58 + i%3*.14);
      const x = Math.cos(angle)*distance, z = Math.sin(angle)*distance;
      const size = (.13 + .08*Math.sin(Math.PI*t))*(1 - t*.4);
      const y = size*.60 + .50*spread + .12*Math.sin(i);
      for (let edge = 0; edge < 8; edge++) {
        const [ax, ay] = circle[edge*4], [bx, by] = circle[(edge+1)*4];
        this.face(x,y,z,0,0,dust);
        this.face(x,y,z,ax*size,ay*size*.8,ay > .1 ? chalk : ochre);
        this.face(x,y,z,bx*size,by*size*.8,by > .1 ? chalk : ochre);
      }
    }
  }

  private bite(t: number) {
    for (let i = 0; i < 4; i++) {
      const [dx, dy] = circle[i*8+3], inner = .27 + .32*t, outer = inner + .18*(1-t);
      this.face(0,0,0,dx*inner-dy*.04,dy*inner+dx*.04,ivory);
      this.face(0,0,0,dx*outer,dy*outer,chalk);
      this.face(0,0,0,dx*inner+dy*.04,dy*inner-dx*.04,ivory);
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
