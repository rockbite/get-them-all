import { type Camera, type Ray, Raycaster, Vector2, Vector3 } from 'three/webgpu';
import { arrivalScale, type Passenger } from './StationPassenger';
import type { DensePassengers } from './DensePassengers';
import { vipWalkerScale } from './vipAppearance';

/** Pick the frontmost walker under a tap, or the closest silhouette within a small touch margin. */
export class PassengerTap {
  best?: Passenger;
  private readonly ray: Ray;
  private readonly bottom = new Vector3();
  private readonly top = new Vector3();
  private readonly nearest = new Vector3();
  private gap: number;
  private depth = Infinity;

  constructor(x: number, y: number, height: number, camera: Camera, offsetX: number, offsetZ: number) {
    const caster = new Raycaster();
    caster.setFromCamera(new Vector2(2 * x, -2 * y), camera);
    this.ray = caster.ray;
    this.ray.origin.x -= offsetX;
    this.ray.origin.z -= offsetZ;
    // Five logical pixels, capped in world space when the player zooms far out.
    this.gap = Math.min(.35, 10 / (height * camera.projectionMatrix.elements[5]));
  }

  consider(p: Passenger, alpha: number, now: number, dt: number) {
    let scale: number;
    if (p.packedSlot >= 0) {
      // The street shader grows overflow riders at their reserved landing, on the ground.
      const body = p.packed!.read(p, alpha);
      this.bottom.set(body.x, 0, body.z);
      scale = p.wakeUntil ? 1 : arrivalScale(p.appearedAt, now);
    } else {
      p.place(alpha, now, dt);
      if (p.scale <= .001) return;
      this.bottom.set(p.x, p.y, p.z);
      scale = p.restSpot || p.wakeUntil > now ? 1 : p.scale;
    }
    if (scale <= .001) return;
    if (p.fare?.role) scale *= vipWalkerScale;
    // The default figure is about 1.1 units tall and .45 wide at the head.
    const radius = .225 * scale;
    this.top.copy(this.bottom);
    this.bottom.y += radius;
    this.top.y += .88 * scale;
    const distanceSq = this.ray.distanceSqToSegment(this.bottom, this.top, this.nearest);
    if (distanceSq > (radius + this.gap) ** 2) return;
    const gap = Math.max(0, Math.sqrt(distanceSq) - radius);
    const depth = this.ray.origin.distanceTo(this.nearest) - Math.sqrt(Math.max(0, radius * radius - distanceSq));
    if (gap === this.gap && depth >= this.depth) return;
    this.gap = gap;
    this.depth = depth;
    this.best = p;
  }

  hitsDiverted(members: readonly Passenger[], crowd: DensePassengers, exits: readonly Passenger[][], alpha: number, dt: number) {
    const now = crowd.renderTime;
    for (const p of members) this.consider(p, alpha, now, dt);
    if (!this.best) return false;
    const considerOrdinary = (p: Passenger) => {
      if (!p.diversionTone) this.consider(p, alpha, now, dt);
    };
    if (crowd.packed) {
      const at = this.streetPoint();
      const nearby: Passenger[] = [];
      crowd.packed.neighbors(at.x, at.z, 2, nearby, alpha);
      crowd.sleepers?.nearbyParked(at.x, at.z, 2, nearby);
      for (const p of nearby) considerOrdinary(p);
      for (const stream of exits) for (const p of stream) considerOrdinary(p);
    } else {
      for (const p of crowd.people) considerOrdinary(p);
    }
    return !!this.best.diversionTone;
  }

  /** Packed walkers and parked sleepers stand on the ground; query their spatial indices at torso height. */
  streetPoint() {
    const ray = this.ray;
    if (Math.abs(ray.direction.y) < .001) return this.best!;
    return ray.at((.55 - ray.origin.y) / ray.direction.y, this.nearest);
  }
}
