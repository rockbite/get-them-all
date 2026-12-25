import { Color, Group, Vector3, type OrthographicCamera } from 'three/webgpu';
import type { SynthTone } from '../../../audio/CueCatalog';
import type { EventClassContext } from '../EventClass';
import { AirbornePassenger } from './AirbornePassenger';

type Mouth = (out: Vector3, biteSeconds?: number) => boolean;
const mouthHold = .54, kickToCatch = 1.18;
const lensFlight = .82, lensStick = .53, lensSlide = .87;
// A street throw lands with a big hop and a small one, lies dazed for a beat, then pops away.
const hopSeconds = .3, settleSeconds = .5, dazedSeconds = .1, popSeconds = .2;
const landSeconds = settleSeconds + dazedSeconds + popSeconds;
// Cartoon timing for the arc: a fast launch, a hang at the top and a fast drop.
const hang = .45;
// The rider is the crowd's colour, so a street throw blinks toward white for a moment on the hit.
const white = new Color(1, 1, 1);
export const lensThwap = [
  { waveform: 'triangle', fromHz: 218, toHz: 64, attackMs: 2, decayMs: 92, gain: .059, delayMs: 0 },
  { waveform: 'sine', noise: true, fromHz: 1850, toHz: 410, decayMs: 44, gain: .036, delayMs: 0 },
  { waveform: 'sine', fromHz: 98, toHz: 171, decayMs: 68, gain: .019, delayMs: 35 },
] as const satisfies readonly SynthTone[];
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const ease = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t); };
const arch = (n: number) => { const t = clamp(n); return 4 * t * (1 - t); };
// A short pulse on contact with the glass.
const jelly = (t: number) => t < 0 ? 0 : Math.exp(-13 * t) * Math.cos(27 * t);

/** One host walker follows the jaws, then its own throw trajectory. */
export class ThrownPassenger {
  private readonly walker;
  private readonly root;
  private readonly heading = new Group();
  private readonly body = new Group();
  private readonly tilt = this.body.quaternion.clone();
  private readonly base = new Color();
  private readonly start = new Vector3();
  private readonly release = new Vector3();
  private readonly socket = new Vector3();
  private readonly lens = new Vector3();
  // A small camera bump when the rider hits the glass.
  private readonly shake = new Vector3();
  private readonly shaken = new Vector3();
  private shook = false;
  private age = 0;
  private yaw = 0;
  private side = 1;
  private towardCamera = false;
  private combo = false;
  private kind: 'bite' | 'kick' = 'bite';
  private released = false;
  private catchSampled = false;
  private disposed = false;

  constructor(private readonly ctx: EventClassContext, private readonly mouthPosition: Mouth) {
    this.walker = new AirbornePassenger(ctx.scene);
    this.root = this.walker.mesh;
  }

  show(kind: 'bite' | 'kick', x: number, z: number, yaw: number,
    pending: boolean, towardCamera: boolean, age: number, kickCatch = false) {
    if (this.disposed) return;
    this.kind = kind;
    this.combo = kind === 'kick' && kickCatch;
    this.start.set(x, kind === 'kick' ? .50 : .66, z);
    this.release.copy(this.start);
    this.yaw = yaw;
    this.side = Math.sin(x * 2.1 + z + yaw) < 0 ? -1 : 1;
    this.towardCamera = towardCamera;
    this.base.set(pending ? this.ctx.skin.scene.sleepingHumanColor ?? '#a61927' : this.ctx.skin.scene.humanColor ?? '#424242');
    this.root.material.color.copy(this.base);
    this.age = Math.max(0, age);
    this.released = this.catchSampled = false;
    this.root.visible = true;
    this.update(0);
  }

  update(dt: number) {
    this.settleShake();
    if (!this.root.visible) return;
    const before = this.age;
    this.age += dt;
    const catchTime = this.combo ? kickToCatch : 0;
    const launchTime = this.kind === 'bite' || this.combo ? catchTime + mouthHold : 0;
    const flight = this.towardCamera ? lensFlight : this.kind === 'bite' || this.combo ? 1.32 : 1.12;
    const air = this.age - launchTime, after = air - flight;
    this.root.material.color.copy(this.base);
    if (!this.towardCamera) this.root.material.color.lerp(white, this.glow(air, launchTime > 0));
    if (after >= (this.towardCamera ? lensStick + lensSlide : landSeconds)) {
      this.clear();
      return;
    }
    this.root.scale.setScalar(1);
    this.heading.rotation.set(0, this.yaw, 0);
    if (air < 0) {
      const popping = this.age < catchTime;
      // The combination keeps its footing and heading. Sample its future catch once,
      // then follow the live jaw each tick after the rider reaches the teeth.
      if ((!popping || !this.catchSampled) && this.mouthPosition(this.socket, popping ? .64 : undefined)) {
        this.release.copy(this.socket);
        this.catchSampled = popping;
      }
      this.root.position.copy(this.release);
      let swing = 1;
      if (popping) {
        const u = clamp(this.age / catchTime);
        this.root.position.lerpVectors(this.start, this.release, u);
        this.root.position.y += 5.8 * u * (1 - u);
        swing = ease(u);
      }
      this.body.rotation.set(.14 * swing, 0, this.side * swing * (1.17 + .13 * Math.sin(this.age * 13)));
      this.pose(1, 0);
      return;
    }

    if (!this.released) {
      // Sample at the release key even when this render step crossed the entire mouth hold.
      if (launchTime && this.mouthPosition(this.socket, 1.18)) this.release.copy(this.socket);
      this.released = true;
    }
    const u = clamp(air / flight);
    const caughtRoll = launchTime ? this.side * 1.17 : 0;
    if (this.towardCamera) {
      // Bump the world first, so the rider stays glued to the glass while the scene shakes behind it.
      if (after >= 0) this.bump(after);
      this.lensPose(u, after, caughtRoll);
      if (dt > 0 && dt <= .25 && before < launchTime + flight && this.age >= launchTime + flight)
        this.ctx.audio.play(lensThwap, this.side * .14, 'lensThwap');
    } else {
      const distance = launchTime ? 5.2 : 4.3, peak = launchTime ? 2.5 : 2.1, height = this.release.y;
      // Progress along the arc: quick off the mark, slow over the top, quick into the ground.
      const s = u + hang * Math.sin(2 * Math.PI * u) / (2 * Math.PI);
      const t = Math.max(0, after), settle = clamp(t / settleSeconds), slide = 1 - (1 - settle) ** 2;
      const pop = clamp((t - settleSeconds - dazedSeconds) / popSeconds);
      const forward = distance * s + .6 * slide;
      const aside = this.side * (.76 * s + .15 * slide);
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      this.root.position.set(this.release.x + forward * sin + aside * cos,
        (1 - s) * height + 4 * peak * s * (1 - s),
        this.release.z + forward * cos - aside * sin);
      const top = Math.sin(Math.PI * s) ** 2;
      if (after < 0) this.root.scale.setScalar(1 + .14 * top);
      else this.root.scale.setScalar(pop < .3 ? 1 + .22 * ease(pop / .3) : 1.22 * (1 - ((pop - .3) / .7) ** 2));
      const dazed = t > settleSeconds ? .1 * Math.sin((t - settleSeconds) * 22) * (1 - pop) : 0;
      this.body.rotation.set(2 * Math.PI * s + .7 * slide, 0,
        caughtRoll * (1 - s) + this.side * (2.5 * Math.PI * s + .45 * slide) + dazed);
      const brace = 1 - ease((u - .50) / .25);
      this.pose(brace * (1 - .75 * top), brace * top);
      const hop = after < 0 ? 0 : t < hopSeconds ? .42 * arch(t / hopSeconds)
        : .12 * arch((t - hopSeconds) / (settleSeconds - hopSeconds));
      if (u > .75) this.walker.floorContact(this.tilt, hop, after >= 0);
    }
  }

  /** How far toward white: a short, soft blink on the hit and another as a bitten rider is let go. */
  private glow(air: number, released: boolean) {
    const blink = (t: number) => t < 0 ? 0 : .55 * (1 - ease(t / .12));
    return Math.max(blink(this.age), released ? blink(air) : 0);
  }

  private pose(flail: number, spread: number) {
    this.tilt.copy(this.heading.quaternion).multiply(this.body.quaternion);
    this.walker.pose(this.tilt, this.age * 14, flail, spread);
  }

  /** On the lens the rider spreads its limbs in camera space. It has no HUD hit target. */
  private lensPose(u: number, after: number, caughtRoll: number) {
    const camera = this.ctx.scene.camera as OrthographicCamera;
    camera.updateWorldMatrix(true, false);
    const projection = camera.projectionMatrix.elements;
    const width = 2 / projection[0], height = 2 / projection[5];
    // A little smaller than half the screen, so the dinosaur stays readable behind the splat.
    const size = Math.min(width * .40, height * .40);
    const slide = clamp((after - lensStick) / lensSlide);
    // Sticky creep down the glass first, then it lets go and drops out of frame.
    const creep = ease(slide / .45), drop = clamp((slide - .45) / .55);
    const nx = this.side * (.14 + .03 * creep + .10 * drop), ny = .10 - .09 * creep - 1.9 * drop * drop;
    // Solve the orthographic projection at a depth just beyond the near clip. Matching
    // the live projection keeps the stuck rider on the same piece of glass through a pan or zoom.
    this.lens.set((nx - projection[12]) / projection[0], (ny - projection[13]) / projection[5],
      -camera.near - size * .49 - .6).applyMatrix4(camera.matrixWorld);
    const approach = u * u;
    this.root.position.lerpVectors(this.release, this.lens, approach);
    this.root.position.y += 5.4 * u * (1 - u);
    this.heading.quaternion.slerp(camera.quaternion, ease(u));
    const scale = 1 + (size - 1) * approach * approach;
    const flatten = ease((u - .84) / .16);
    // A brief impact pulse keeps the original head-to-body proportions at close range.
    this.root.scale.setScalar(scale * (1 + .065 * jelly(after)));
    // One quick tumble that finishes early, so the rider faces the player spread-eagled before contact.
    const spin = 1 - (1 - clamp(u / .78)) ** 2;
    this.body.rotation.set(2 * Math.PI * spin, 0, caughtRoll * (1 - spin) +
      this.side * ((2 * Math.PI + .16) * spin + .22 * creep + 1.7 * drop * drop));
    const energy = after < 0 ? (1 - flatten) * (1 - ease((u - .55) / .25)) : .6 * drop;
    this.pose(energy, ease((u - .48) / .40) * (1 - .5 * drop));
  }

  /** A short, decaying vertical bump with a touch of sideways kick toward the throw. */
  private bump(after: number) {
    if (after >= .32) return;
    const camera = this.ctx.scene.camera as OrthographicCamera;
    camera.updateWorldMatrix(true, false);
    const height = 2 / camera.projectionMatrix.elements[5];
    const amount = -.012 * height * Math.exp(-after * 13) * Math.cos(after * 2 * Math.PI * 7);
    const e = camera.matrixWorld.elements;
    // Columns 0 and 1 of the camera matrix are the screen's right and up directions in the world.
    this.shake.set(e[4] + .35 * this.side * e[0], e[5] + .35 * this.side * e[1], e[6] + .35 * this.side * e[2])
      .multiplyScalar(amount);
    camera.position.add(this.shake);
    camera.updateMatrixWorld();
    this.shaken.copy(camera.position);
    this.shook = true;
  }

  /** Remove last frame's bump, unless the host has already re-framed the camera since. */
  private settleShake() {
    if (!this.shook) return;
    const camera = this.ctx.scene.camera;
    if (camera.position.equals(this.shaken)) {
      camera.position.sub(this.shake);
      camera.updateMatrixWorld();
    }
    this.shook = false;
  }

  clear() { this.settleShake(); this.root.visible = false; }

  dispose() {
    this.clear();
    this.disposed = true;
    // The event scene releases the private mesh and material on exit.
  }
}
