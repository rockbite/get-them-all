import { OrthographicCamera, Plane, Raycaster, Vector2, Vector3 } from 'three/webgpu';
import { parkAttractions } from '../../../game/park/ParkCatalog';

export interface ParkGroundPoint { x: number; z: number; }
export interface ParkScreenPoint { x: number; y: number; visible?: boolean; }

/** One orthographic view owns pan/zoom and a conservative culling window, independently of HUD layout. */
export class ParkCamera {
  readonly camera = new OrthographicCamera(-6, 6, 12, -12, .1, 120);
  readonly bounds = { minX: -12, maxX: 12, minZ: -20, maxZ: 15 };
  private width = 390;
  private height = 844;
  private top = 70;
  private bottom = 680;
  private span = 11.8;
  private targetSpan = this.span;
  /** The player's own zoom, restored after a construction close-up. */
  private restSpan = this.span;
  private site?: { x: number; z: number; width: number; depth: number; height: number };
  private x = -.5;
  private z = -1.5;
  private targetX = this.x;
  private targetZ = this.z;
  private readonly elevation = Math.asin(.815);
  private readonly yaw = 18 * Math.PI / 180;
  private readonly sinYaw = Math.sin(this.yaw);
  private readonly cosYaw = Math.cos(this.yaw);
  private readonly raycaster = new Raycaster();
  private readonly plane = new Plane(new Vector3(0, 1, 0));
  private readonly rayPoint = new Vector2();
  private readonly v = new Vector3();
  private readonly a = { x: 0, z: 0 };
  private readonly b = { x: 0, z: 0 };
  private dirty = true;
  private queueEnd = 6;
  private readonly leftPan = Math.min(-5, ...parkAttractions.map(a => a.position.x - 1.5));
  private parkEnd = Math.min(...parkAttractions.map(a => a.position.z - a.footprint.depth / 2 - 1.4));

  setParkEnd(end: number) {
    this.parkEnd = end;
    if (this.site) return;
    this.z = this.clampZ(this.z); this.targetZ = this.clampZ(this.targetZ); this.dirty = true;
  }

  setQueueEnd(end: number) { this.queueEnd = Math.max(6, end); }

  resize(width: number, height: number, top: number, bottom: number) {
    this.width = width; this.height = height; this.top = top; this.bottom = bottom;
    if (!this.site) { this.z = this.clampZ(this.z); this.targetZ = this.clampZ(this.targetZ); }
    this.dirty = true; this.update(0);
  }

  /** Fit the whole ride, however tall, into the space the HUD leaves free. */
  private frameSite() {
    const s = this.site!, sin = Math.sin(this.elevation), lean = Math.cos(this.elevation) / sin * s.height * .5;
    const across = s.width * this.cosYaw + s.depth * this.sinYaw + 1.1;
    const down = (s.depth * this.cosYaw + s.width * this.sinYaw) * sin + s.height * Math.cos(this.elevation) + .7;
    this.targetSpan = Math.max(7.6, Math.min(20, Math.max(across, down * this.width / Math.max(120, this.bottom - this.top))));
    this.targetX = s.x - lean * this.sinYaw; this.targetZ = s.z - lean * this.cosYaw;
  }

  update(dt: number) {
    if (this.site) this.frameSite();
    const k = dt > 0 ? 1 - Math.exp(-7 * dt) : 0;
    if (Math.abs(this.targetSpan - this.span) > .002) {
      this.span += (this.targetSpan - this.span) * (dt > 0 ? 1 - Math.exp(-4.5 * dt) : 0);
      this.dirty = true;
    }
    if (Math.abs(this.targetX - this.x) + Math.abs(this.targetZ - this.z) > .002) {
      this.x += (this.targetX - this.x) * k;
      this.z += (this.targetZ - this.z) * k;
      this.dirty = true;
    }
    if (!this.dirty) return;
    this.dirty = false;
    const height = this.span * this.height / this.width;
    const offset = ((this.top + this.bottom) / 2 - this.height / 2) * this.span / this.width;
    const shift = offset / Math.sin(this.elevation);
    const aimX = this.x - shift * this.sinYaw, aimZ = this.z - shift * this.cosYaw;
    const reach = 46 * Math.cos(this.elevation);
    this.camera.position.set(aimX + reach * this.sinYaw, 46 * Math.sin(this.elevation), aimZ + reach * this.cosYaw);
    this.camera.lookAt(aimX, 0, aimZ);
    this.camera.left = -this.span / 2; this.camera.right = this.span / 2;
    this.camera.top = height / 2; this.camera.bottom = -height / 2;
    this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
    this.bounds.minX = this.bounds.minZ = Infinity;
    this.bounds.maxX = this.bounds.maxZ = -Infinity;
    for (let corner = 0; corner < 4; corner++) {
      this.screenToGround(corner & 1 ? this.width : 0, corner & 2 ? this.height : 0, this.a);
      this.bounds.minX = Math.min(this.bounds.minX, this.a.x - 3);
      this.bounds.maxX = Math.max(this.bounds.maxX, this.a.x + 3);
      this.bounds.minZ = Math.min(this.bounds.minZ, this.a.z - 7);
      this.bounds.maxZ = Math.max(this.bounds.maxZ, this.a.z + 3);
    }
  }

  pan(dx: number, dy: number) {
    this.site = undefined;
    const across = dx * this.span / this.width, down = dy * this.span / this.width / Math.sin(this.elevation);
    this.x = Math.max(this.leftPan, Math.min(5, this.x - across * this.cosYaw - down * this.sinYaw));
    this.z = this.clampZ(this.z + across * this.sinYaw - down * this.cosYaw);
    this.targetX = this.x; this.targetZ = this.z;
    this.dirty = true; this.update(0);
  }

  zoom(factor: number, screenX = this.width / 2, screenY = (this.top + this.bottom) / 2) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.site = undefined;
    this.screenToGround(screenX, screenY, this.a);
    const oldX = this.a.x, oldZ = this.a.z;
    this.span = this.targetSpan = this.restSpan = Math.max(8.2, Math.min(20, this.span / factor));
    this.dirty = true; this.update(0);
    this.screenToGround(screenX, screenY, this.b);
    this.x += oldX - this.b.x; this.z += oldZ - this.b.z;
    this.z = this.clampZ(this.z);
    this.targetX = this.x; this.targetZ = this.z;
    this.dirty = true; this.update(0);
  }

  private clampZ(z: number) {
    // At the upper world edge, put the final crossover near the top safe area, not at viewport center.
    const toTop = ((this.top + this.bottom) / 2 - this.top - 24) * this.span / this.width / Math.sin(this.elevation);
    const minimum = Math.min(-1.5, this.parkEnd + toTop * this.cosYaw - this.span / 2 * this.sinYaw);
    return Math.max(minimum, Math.min(this.queueEnd, z));
  }

  focus(x: number, z: number) { this.release(); this.targetX = x; this.targetZ = this.clampZ(z); }

  /** Lean in on a building site, then drift back to the player's zoom. */
  closeUp(x: number, z: number, width: number, depth: number, height: number) { this.site = { x, z, width, depth, height }; }
  release() {
    if (this.site) { this.site = undefined; this.targetX = this.x; this.targetZ = this.clampZ(this.z); }
    this.targetSpan = this.restSpan;
  }
  /** A quick inward bump on an impact; the ordinary easing carries it back out. */
  bump(amount: number) { this.span *= 1 - amount; this.dirty = true; }

  screenToGround(x: number, y: number, out: ParkGroundPoint) {
    return this.screenToPlane(x, y, 0, out);
  }

  screenToPlane(x: number, y: number, height: number, out: ParkGroundPoint) {
    this.plane.constant = -height;
    this.rayPoint.set(x / this.width * 2 - 1, 1 - y / this.height * 2);
    this.raycaster.setFromCamera(this.rayPoint, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.plane, this.v);
    if (!hit) return false;
    out.x = hit.x; out.z = hit.z;
    return true;
  }

  project(x: number, y: number, z: number, out: ParkScreenPoint) {
    this.v.set(x, y, z).project(this.camera);
    out.x = (this.v.x + 1) * this.width / 2;
    out.y = (1 - this.v.y) * this.height / 2;
    out.visible = this.v.z > -1 && this.v.z < 1 && out.x > -40 && out.x < this.width + 40
      && out.y > this.top && out.y < this.bottom;
    return out;
  }

  inspect() { return { x: this.x, z: this.z, worldWidth: this.span,
    elevation: this.elevation * 180 / Math.PI, yaw: this.yaw * 180 / Math.PI, bounds: { ...this.bounds } }; }
}
