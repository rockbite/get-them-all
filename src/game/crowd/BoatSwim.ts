import { ferry, type StationPlace } from '../stations/StationLayout';
import { wadingHeight } from '../layouts/HarborGround';

type Point = { x: number; z: number };
export class BoatSwim {
  private readonly drop: number;
  readonly length: number;
  constructor(readonly rail: Point, readonly splash: Point, readonly target: Point, readonly shore: Point) {
    this.drop = Math.hypot(rail.x-splash.x, rail.z-splash.z, ferry.deckY-wadingHeight);
    this.length = this.drop + Math.hypot(target.x-splash.x,target.z-splash.z);
  }

  at(progress: number, out: Point & { y: number }) {
    const distance = progress*this.length;
    const entering = distance < this.drop;
    const a = entering ? this.rail : this.splash, b = entering ? this.splash : this.target;
    const t = entering ? distance/this.drop : (distance-this.drop)/Math.max(.0001,this.length-this.drop);
    out.x = a.x + (b.x-a.x)*t;
    out.z = a.z + (b.z-a.z)*t;
    out.y = entering ? ferry.deckY + (wadingHeight-ferry.deckY)*t*t : wadingHeight;
  }
}

/** Validate the swim once as the berth allocates it. No navigation queries run during a stroke. */
export function boatSwim(place: StationPlace, places: readonly StationPlace[], target: Point, shore: Point) {
  const harbor = place.ground;
  if (!harbor || place.appearance?.model !== 'rescue-boat') return;
  const c = Math.cos(place.angle), s = Math.sin(place.angle);
  const dx = target.x-place.center.x, dz = target.z-place.center.z;
  const across = dx*c-dz*s-ferry.parkedX-ferry.gangwayX;
  const outboard = dx*s+dz*c;
  const bow = outboard > 2.7 && Math.abs(across) < outboard - 1.65;
  if ((!bow && Math.abs(across) < 1.05) || dx*dx+dz*dz > 16*16) return;
  const side = Math.sign(across), forward = Math.max(.12, Math.min(1.65, dx*s+dz*c));
  const point = (width: number) => {
    const x = ferry.parkedX + ferry.gangwayX + (bow ? Math.max(-.20,Math.min(.20,across)) : side*width);
    const z = bow ? 1.60 + width : forward;
    return { x: place.center.x+c*x+s*z, z: place.center.z-s*x+c*z };
  };
  const splash = point(1.08);
  const steps = Math.max(1, Math.ceil(Math.hypot(splash.x-target.x,splash.z-target.z)/.38));
  for (let i=0; i<=steps; i++) {
    const t = i/steps, x = splash.x+(target.x-splash.x)*t, z = splash.z+(target.z-splash.z)*t;
    if (!harbor.insideChannelExtent(x,z) || harbor.isDry(x,z,-.15) || harbor.hitsProp(x,z) || places.some(p=>p.hit(x,z,.20))) return;
  }
  return new BoatSwim(point(.63),splash,target,shore);
}
