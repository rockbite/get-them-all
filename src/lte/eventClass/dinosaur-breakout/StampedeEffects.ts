import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicNodeMaterial,
  SphereGeometry, TSL, Vector3,
} from 'three/webgpu';
import type { SynthTone } from '../../../audio/CueCatalog';
import type { EventClassContext } from '../EventClass';
import { StampedeLossTally } from './StampedeLossTally';
import { stampedeTiming } from './DinosaurStampede';

export const stampedeSounds = {
  stampedeRoar: [
    { waveform: 'triangle', fromHz: 106, toHz: 41, attackMs: 52, holdMs: 70, decayMs: 350, gain: .063, delayMs: 0 },
    { waveform: 'sine', noise: true, fromHz: 1080, toHz: 170, attackMs: 68, decayMs: 360, gain: .046, delayMs: 15 },
    { waveform: 'triangle', fromHz: 193, toHz: 64, decayMs: 260, gain: .020, delayMs: 96 },
  ],
  stampedeFoot: [
    { waveform: 'sine', fromHz: 92, toHz: 38, attackMs: 2, decayMs: 128, gain: .038, delayMs: 0 },
    { waveform: 'sine', noise: true, fromHz: 665, toHz: 165, decayMs: 100, gain: .014, delayMs: 3 },
  ],
  stampedeHit: [
    { waveform: 'triangle', fromHz: 174, toHz: 42, attackMs: 2, decayMs: 160, gain: .060, delayMs: 0 },
    { waveform: 'sine', noise: true, fromHz: 1800, toHz: 300, decayMs: 130, gain: .033, delayMs: 5 },
    { waveform: 'triangle', fromHz: 510, toHz: 162, decayMs: 125, gain: .016, delayMs: 23 },
  ],
} as const satisfies Record<string, readonly SynthTone[]>;

const dustLife = .56, fallLife = .94;
const amber = new Color(0xffaf33), honey = new Color(0xffdc85), ochre = new Color(0xac7955);
const clayDust = new Color(0xdab58a), dustLight = new Color(0xffdfaa);
const circle = Array.from({ length: 25 }, (_, i) => [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)]);
const saturate = (n: number) => Math.max(0, Math.min(1, n));

/** A low-poly passenger in the crowd's proportions, with an open-legged, arms-out fall silhouette. */
function fallingPassenger() {
  const sphere = new SphereGeometry(1, 6, 4);
  const position = sphere.attributes.position, index = sphere.index!;
  const vertices: number[] = [];
  function part(x: number, y: number, rx: number, ry: number, rz: number, turn: number) {
    const sin = Math.sin(turn), cos = Math.cos(turn);
    for (let i = 0; i < index.count; i++) {
      const j = index.getX(i), nx = position.getX(j), ny = position.getY(j), nz = position.getZ(j);
      vertices.push(x + cos*rx*nx - sin*ry*ny, y + sin*rx*nx + cos*ry*ny, rz*nz,
        .76 + .24*ny + .1*nx + .08*nz);
    }
  }
  part(0,.35,.225,.225,.221,0);
  part(0,0,.185,.218,.146,0);
  for (const side of [-1,1]) {
    part(side*.255,.044,.062,.192,.063,side*.94);
    part(side*.128,-.278,.075,.205,.077,side*.25);
  }
  sphere.dispose();
  return new Float32Array(vertices);
}

const passenger = fallingPassenger();
const dustSlots = 4, fallSlots = 8;
const maxVertices = dustSlots * (24*6 + 5*8*3 + 5*3) + fallSlots * passenger.length/4 + 24*6*2;

/** Warning marks, dirt and knocked passengers share one transient draw with a fixed vertex budget. */
export class StampedeEffects {
  readonly ready: Promise<void>;
  private readonly geometry = new BufferGeometry();
  private readonly positions = new BufferAttribute(new Float32Array(3 * maxVertices), 3).setUsage(DynamicDrawUsage);
  private readonly colors = new BufferAttribute(new Float32Array(3 * maxVertices), 3).setUsage(DynamicDrawUsage);
  private readonly strengths = new BufferAttribute(new Float32Array(maxVertices), 1).setUsage(DynamicDrawUsage);
  private readonly material = new MeshBasicNodeMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
  });
  readonly mesh = new Mesh(this.geometry, this.material);
  private readonly warning = { x: 0, z: 0, age: Infinity };
  private readonly prints = Array.from({ length: dustSlots }, () => ({ x: 0, z: 0, yaw: 0, age: Infinity, hit: false }));
  private readonly fallen = Array.from({ length: fallSlots }, () => ({ x: 0, z: 0, yaw: 0, age: Infinity, reach: 0, pending: false }));
  private readonly tally: StampedeLossTally;
  private readonly passengerColor: Color;
  private readonly pendingColor: Color;
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly screen = new Vector3();
  private printIndex = 0;
  private fallIndex = 0;
  private count = 0;
  private longFrame = false;

  constructor(private readonly ctx: EventClassContext) {
    this.tally = new StampedeLossTally(ctx);
    this.ready = this.tally.ready;
    this.passengerColor = new Color(ctx.skin.scene.humanColor ?? '#424242');
    this.pendingColor = new Color(ctx.skin.scene.sleepingHumanColor ?? '#a61927');
    this.geometry.setAttribute('position', this.positions);
    this.geometry.setAttribute('color', this.colors);
    this.geometry.setAttribute('strength', this.strengths);
    this.geometry.setDrawRange(0, 0);
    this.material.opacityNode = TSL.attribute('strength', 'float');
    this.material.outputNode = ctx.scene.output;
    this.mesh.name = 'Stampede footfalls and fallen passengers';
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    ctx.scene.root.add(this.mesh);
  }

  start(x: number, z: number, age: number) {
    this.tally.reset();
    if (age >= stampedeTiming.windup) return;
    this.warning.x = x;
    this.warning.z = z;
    this.warning.age = Math.max(0, age);
    this.sound('stampedeRoar', x, z, age);
    this.draw();
  }

  step(x: number, z: number, yaw: number, hits: number, age: number, pendingHits = 0, kickSide = 0) {
    age = Math.max(0, age);
    this.tally.hit(x, z, hits, age);
    if (kickSide) this.sound('stampedeHit', x, z, age);
    else if (age < dustLife) {
      const print = this.prints[this.printIndex++ % this.prints.length];
      print.x = x; print.z = z; print.yaw = yaw; print.hit = hits > 0; print.age = age;
      this.sound(print.hit ? 'stampedeHit' : 'stampedeFoot', x, z, age);
    }
    if (age >= fallLife) return;
    for (let i = 0; i < Math.min(hits, fallSlots); i++) {
      const j = this.fallIndex++, slot = this.fallen[j % this.fallen.length];
      slot.x = x; slot.z = z; slot.age = age;
      slot.yaw = yaw + (kickSide || (j % 2 ? -1 : 1)) * (1.04 + (j % 3) * .27);
      slot.pending = i < pendingHits;
      slot.reach = (kickSide ? 1.70 : 1.24) + (j % 3) * .23;
    }
    this.draw();
  }

  update(dt: number) {
    this.tally.update(dt);
    this.longFrame = dt > .25;
    if (!this.mesh.visible) return;
    this.warning.age += dt;
    for (const print of this.prints) print.age += dt;
    for (const slot of this.fallen) slot.age += dt;
    this.draw();
  }

  private sound(key: keyof typeof stampedeSounds, x: number, z: number, age: number) {
    if (age >= .14 || this.longFrame) return;
    this.screen.set(x, 0, z).project(this.ctx.scene.camera);
    this.ctx.audio.play(stampedeSounds[key], Math.max(-.75, Math.min(.75, this.screen.x*.65)), key);
  }

  private draw() {
    this.count = 0;
    const camera = this.ctx.scene.camera;
    camera.updateWorldMatrix(true, false);
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(camera.matrixWorld, 1);
    const w = this.warning;
    if (w.age < stampedeTiming.windup) {
      const t = w.age / stampedeTiming.windup;
      // Two expanding, broken lines leave the dinosaur and the crowd visible between the arcs.
      this.ring(w.x,w.z,1.15 + 1.28*t,.15,amber,.95*(1 - t*t),true);
      this.ring(w.x,w.z,.88 + .98*t,.065,honey,.93*(1 - t*t),true);
    }
    for (const print of this.prints) {
      if (print.age < dustLife) this.footprint(print.x, print.z, print.yaw, print.age/dustLife, print.hit);
    }
    for (const f of this.fallen) {
      if (f.age < fallLife) this.fall(f.x, f.z, f.yaw, f.age, f.reach, f.pending ? this.pendingColor : this.passengerColor);
    }
    this.geometry.setDrawRange(0, this.count);
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    for (const attribute of [this.positions, this.colors, this.strengths]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  private vertex(x: number, y: number, z: number, color: Color, alpha: number, shade = 1) {
    this.positions.setXYZ(this.count,x,y,z);
    this.colors.setXYZ(this.count,color.r*shade,color.g*shade,color.b*shade);
    this.strengths.setX(this.count++,alpha);
  }

  private face(x: number, y: number, z: number, u: number, v: number, color: Color, alpha: number) {
    const r = this.right, a = this.up;
    this.vertex(x + r.x*u + a.x*v, y + r.y*u + a.y*v, z + r.z*u + a.z*v, color, alpha);
  }

  private ring(x: number, z: number, radius: number, width: number, color: Color, alpha: number, broken: boolean) {
    const inner = radius - width;
    for (let i = 0; i < 24; i++) {
      if (broken && i%6 === 5) continue;
      const [ax,az] = circle[i], [bx,bz] = circle[i+1];
      this.vertex(x+ax*inner,.055,z+az*inner,color,alpha); this.vertex(x+ax*radius,.055,z+az*radius,color,alpha);
      this.vertex(x+bx*radius,.055,z+bz*radius,color,alpha); this.vertex(x+bx*radius,.055,z+bz*radius,color,alpha);
      this.vertex(x+bx*inner,.055,z+bz*inner,color,alpha); this.vertex(x+ax*inner,.055,z+az*inner,color,alpha);
    }
  }

  private footprint(x: number, z: number, yaw: number, t: number, hit: boolean) {
    const spread = 1 - (1-t)**2, alpha = 1 - t*t;
    if (hit) this.ring(x,z,.26 + spread*.90,.10,amber,alpha*.85,false);
    for (let i = 0; i < 5; i++) {
      const a = yaw + Math.PI + (i-2)*.68, distance = .15 + spread*(.62 + i%2*.26);
      const px = x+Math.sin(a)*distance, pz = z+Math.cos(a)*distance;
      const r = (.12 + spread*.14) * (i%2 ? .82 : 1), y = r*.6 + spread*(.35 + i%2*.12);
      for (let j = 0; j < 8; j++) {
        const [ax,ay] = circle[j*3], [bx,by] = circle[(j+1)*3];
        this.face(px,y,pz,0,0,clayDust,alpha*.86);
        this.face(px,y,pz,ax*r,ay*r*.8,ay>0 ? dustLight : ochre,alpha*.68);
        this.face(px,y,pz,bx*r,by*r*.8,by>0 ? dustLight : ochre,alpha*.68);
      }
      if (!hit || t >= .64) continue;
      const [ux,uy] = circle[(i*5+1)%24], base=.25+.6*spread, tip=base+.4*(1-t/.64);
      this.face(x,.47,z,ux*base-uy*.052,uy*base+ux*.052,honey,alpha);
      this.face(x,.47,z,ux*tip,uy*tip,dustLight,alpha);
      this.face(x,.47,z,ux*base+uy*.052,uy*base-ux*.052,amber,alpha);
    }
  }

  private fall(x: number, z: number, yaw: number, age: number, reach: number, paint: Color) {
    const u = saturate(age/.55), slide = saturate((age-.55)/.17);
    const tilt = (Math.PI*.51)*u + .17*Math.sin(Math.PI*slide);
    const sin = Math.sin(yaw), cos = Math.cos(yaw), st = Math.sin(tilt), ct = Math.cos(tilt);
    const travel = reach * (1-(1-u)**2) + .25*slide;
    const y = .48*(1-u) + .225*u + 3.3*u*(1-u) + .10*Math.sin(Math.PI*slide);
    const alpha = saturate((fallLife-age)/.19);
    x += sin*travel; z += cos*travel;
    for (let i = 0; i < passenger.length; i += 4) {
      const px = passenger[i], py = passenger[i+1], pz = passenger[i+2], forward = py*st + pz*ct;
      this.vertex(x + px*cos + forward*sin, y + py*ct - pz*st, z - px*sin + forward*cos,
        paint, alpha, passenger[i+3]);
    }
  }

  clear() {
    this.tally.reset();
    this.warning.age = Infinity;
    for (const p of this.prints) p.age = Infinity;
    for (const f of this.fallen) f.age = Infinity;
    this.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
    this.longFrame = false;
  }

  dispose() {
    this.tally.dispose();
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
