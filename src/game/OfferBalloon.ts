import { gameTime } from '#rules/GameActivity';
import { Box3, Group, Matrix4, Mesh, MeshStandardNodeMaterial, Raycaster, Vector3, type Camera, type Node, type Vector2 } from 'three/webgpu';

import type { Gate } from './Gate';
import { vehicleShadow } from './arrivals/VehicleShadow';
import { updateBalloonFans } from '../audio/GameSound';
import { placeHaykBalloonDock } from '../experiments/hayk-balloon/HaykBalloonDock';

const modelUrl = new URL('./models/balloon-offer.glb', import.meta.url).href;
const flightSeconds = 10;
const propellerRadiansPerSecond = 2 * Math.PI * 1.1;
const spinUpSeconds = 2.4;
const coastSeconds = 2;
const departureLeadSeconds = 4;
const balloons = new WeakMap<Gate, OfferBalloon>();

/** Includes the departure flight after the timed HUD offer has ended. */
export function offerBalloonPresent(gate: Gate) { return balloons.get(gate)?.present ?? false; }

/** Expedition balloon at a landing site outside the rear arc of the gate. */
export class OfferBalloon {
  readonly root = new Group();
  private model?: { body: Mesh; propeller: Mesh; counterPropeller: Mesh };
  private readonly picker = new Raycaster();
  private readonly dock = new Vector3();
  private readonly projected = new Vector3();
  private readonly exitBounds = new Box3();
  private readonly worldToClip = new Matrix4();
  private climb = 0;
  private presented = false;
  private loading = false;
  private failed = false;
  private disposed = false;
  private flight = 0;
  private departing = false;
  private rotorSpeed = 0; // Fraction of cruising speed, shared by both propellers.
  private offerUntil = 0;

  private shadow?: ReturnType<typeof vehicleShadow>;
  private basketShadow?: ReturnType<typeof vehicleShadow>;
  private basketBaseY = 0;

  constructor(private readonly gate: Gate, private readonly output: Node) {
    this.gate.root.add(this.root);
    balloons.set(gate, this);
  }

  async prepare() {
    this.loading = true;
    try {
      await this.load();
    } catch (error) {
      this.failed = true;
      console.warn('Balloon model unavailable.', error);
    } finally {
      this.loading = false;
    }
  }

  get offerVisible() { return this.presented || this.failed; }
  get present() { return !!this.model?.body.visible; }

  private async load() {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const model = await new GLTFLoader().loadAsync(modelUrl);
    const mesh = model.scene.getObjectByName('OfferBalloon') as Mesh;
    const propeller = mesh.getObjectByName('BalloonPropeller') as Mesh;
    const counterPropeller = mesh.getObjectByName('BalloonCounterPropeller') as Mesh;
    const parts = [mesh, propeller, counterPropeller];
    const materials = parts.flatMap(part => part.material);
    for (const material of new Set(materials)) material.dispose();
    if (this.disposed) {
      for (const part of parts) part.geometry.dispose();
      return;
    }
    const clay = new MeshStandardNodeMaterial({ vertexColors: true, roughness: .9 });
    clay.outputNode = this.output;
    for (const part of parts) part.material = clay;
    mesh.rotation.y = -.60;
    mesh.visible = false;
    mesh.geometry.computeBoundingBox();
    this.basketBaseY = mesh.geometry.boundingBox!.min.y;
    this.shadow = vehicleShadow(this.output);
    this.shadow.visible = false;
    this.basketShadow = new Mesh(this.shadow.geometry, this.shadow.material.clone());
    this.basketShadow.rotation.y = mesh.rotation.y;
    this.basketShadow.visible = false;
    this.root.add(mesh, this.shadow, this.basketShadow);
    this.model = { body: mesh, propeller, counterPropeller };
  }

  update(dt: number, offerUntil: number, camera: Camera) {
    const active = offerUntil > 0;
    if (!this.model) {
      updateBalloonFans(0, 0, 0);
      if (active && this.failed && !this.loading && offerUntil !== this.offerUntil) void this.prepare();
      this.offerUntil = offerUntil;
      return;
    }
    if (!active && !this.model.body.visible) { updateBalloonFans(0, 0, 0); return; }
    const { body: mesh, propeller, counterPropeller } = this.model;
    const height = this.gate.height;
    const radius = this.gate.radius;
    const size = 1.9584 * height;
    this.dock.set(-.14 * radius, -this.basketBaseY * size, -.87 * radius - 1.60 * height);
    placeHaykBalloonDock(this.gate, this.dock);
    if (active && (offerUntil !== this.offerUntil || this.failed)) {
      this.flight = 0;
      this.departing = false;
      this.rotorSpeed = 1;
      // Start the basket at the top of the current view, then fly in world space.
      const p = this.projected.copy(this.dock).add(this.gate.root.position).project(camera);
      const dockY = p.y;
      this.presented = this.failed || Math.abs(p.x) > 1 || Math.abs(dockY) > 1;
      this.failed = false;
      p.copy(this.dock).add(this.gate.root.position);
      p.y += height;
      p.z -= height;
      const rise = p.project(camera).y - dockY;
      this.climb = rise > .001 ? Math.min(10, Math.max(.5, (1.01 - dockY) / rise)) * height : 2 * height;
    }
    if (active) this.offerUntil = offerUntil;
    const previousSpeed = this.rotorSpeed;
    const parked = this.flight === 1;
    const secondsLeft = active ? (offerUntil - gameTime()) / 1000 : 0;
    // Spin up on the ground so the basket lifts with four seconds still on the offer.
    if (parked && secondsLeft <= departureLeadSeconds + spinUpSeconds) this.departing = true;
    if (active && !this.departing) {
      const descentTime = Math.min(dt, (1 - this.flight) * flightSeconds);
      this.flight = Math.min(1, this.flight + dt / flightSeconds);
      this.rotorSpeed = Math.max(0, previousSpeed - (dt - descentTime) / coastSeconds);
    } else {
      const spinUpTime = (1 - previousSpeed) * spinUpSeconds;
      this.rotorSpeed = Math.min(1, previousSpeed + dt / spinUpSeconds);
      const readyTime = parked ? Math.max(0, dt - spinUpTime) : dt;
      const ascentTime = active ? Math.min(readyTime, Math.max(0, departureLeadSeconds - secondsLeft)) : readyTime;
      this.flight -= ascentTime / flightSeconds;
    }
    const shadow = this.shadow!;
    const basketShadow = this.basketShadow!;
    mesh.visible = shadow.visible = true;
    if (previousSpeed > 0 || this.rotorSpeed > 0) {
      const angle = dt * propellerRadiansPerSecond * (previousSpeed + this.rotorSpeed) / 2;
      propeller.rotation.y = (propeller.rotation.y + angle) % (2 * Math.PI);
      counterPropeller.rotation.y = -propeller.rotation.y;
    }
    // Continue past the arrival point at the same speed until the basket clears the current view.
    const airborne = this.flight < 0 ? 1 - 2 * this.flight : (1 - this.flight) ** 2;
    const lift = this.climb * airborne;
    const { x, y, z } = this.dock;
    mesh.position.set(x, y + lift, z - lift);
    mesh.scale.setScalar(size);
    if (!active && this.flight <= 0) {
      this.worldToClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (this.exitBounds.setFromObject(mesh).applyMatrix4(this.worldToClip).min.y > 1.01) {
        mesh.visible = shadow.visible = basketShadow.visible = false;
        updateBalloonFans(0, 0, 0);
        return;
      }
    }
    if (active && !this.presented) {
      this.presented = this.projected.copy(mesh.position).add(this.gate.root.position).project(camera).y <= .94 || this.flight === 1;
    }
    shadow.position.set(x + .1 * size, .012, mesh.position.z + .06 * size);
    shadow.scale.set(1.05 * size, 1, .80 * size);
    shadow.material.opacity = .46 * Math.max(0, 1 - airborne) ** 4;
    // The basket's short contact shadow fades as its base clears the ground.
    basketShadow.position.set(x, .002, mesh.position.z);
    basketShadow.scale.set(.37 * size, 1, .30 * size);
    basketShadow.material.opacity = Math.max(0, 1 - lift / (.30 * size)) ** 2;
    basketShadow.visible = basketShadow.material.opacity > 0;
    const pos = this.projected.copy(mesh.position).add(this.gate.root.position).project(camera);
    const presence = Math.max(0, Math.min(1, (1.2 - Math.abs(pos.y)) / .55, (1.2 - Math.abs(pos.x)) / .4));
    updateBalloonFans(this.rotorSpeed, this.gate.root.visible && Math.abs(pos.z) <= 1 ? presence * presence : 0, pos.x * .65);
  }

  offerAt(point: Vector2, camera: Camera, currentUntil: number | undefined) {
    const mesh = this.model?.body;
    if (!currentUntil || currentUntil !== this.offerUntil || !mesh?.visible || !this.root.visible || !this.gate.root.visible) return;
    mesh.updateWorldMatrix(true, true);
    this.picker.setFromCamera(point, camera);
    if (this.picker.intersectObject(mesh, true).length) return currentUntil;
  }

  dispose() {
    this.disposed = true;
    if (balloons.get(this.gate) === this) balloons.delete(this.gate);
    this.root.removeFromParent();
    updateBalloonFans(0, 0, 0);
    if (!this.model) return;
    if (this.basketShadow) {
      this.basketShadow.removeFromParent();
      this.basketShadow.material.dispose();
    }
    if (this.shadow) {
      this.shadow.removeFromParent();
      this.shadow.geometry.dispose();
      this.shadow.material.map?.dispose();
      this.shadow.material.dispose();
    }
    const { body, propeller, counterPropeller } = this.model;
    body.removeFromParent();
    body.geometry.dispose();
    propeller.geometry.dispose();
    counterPropeller.geometry.dispose();
    (body.material as MeshStandardNodeMaterial).dispose();
  }
}
