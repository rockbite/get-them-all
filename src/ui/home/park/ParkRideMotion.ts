import type { Group } from 'three/webgpu';
import type { ParkAttraction } from '../../../game/park/ParkCatalog';
import {
  bounce, bounceSpot, bumper, bumperCar, bumperHits, chairLift, chairs, chairSeat, chairTurn, clamp01, ferrisPivot, plotTop,
  slideCushion, teacupOrbit, teacups, teacupSpin, type Spot,
} from '../../../game/park/ParkRideShapes';
import type { ParkRideRuntime, ParkVisitor } from '../../../game/park/ParkTypes';
import type { ParkPuffs } from './ParkPuffs';
import type { RideModel } from './ParkRideModels';

interface Spring { dent: number; speed: number; pressed: boolean }
const TAU = Math.PI * 2;

/** Everything that wobbles, spins, steams or gets squashed by the people on it. */
export class ParkRideMotion {
  private readonly springs: Spring[];
  private readonly spot: Spot = { x: 0, y: 0, z: 0, yaw: 0 };
  private clock = 0;
  private timer = 0;
  private last = 0;
  private readonly cos: number;
  private readonly sin: number;

  constructor(private readonly ride: ParkAttraction, private readonly model: RideModel, private readonly puffs: ParkPuffs) {
    this.springs = model.moving.map(() => ({ dent: 0, speed: 0, pressed: false }));
    this.cos = Math.cos(ride.facing); this.sin = Math.sin(ride.facing);
  }

  private worldX(x: number, z: number) { return this.ride.position.x + x * this.cos + z * this.sin; }
  private worldZ(x: number, z: number) { return this.ride.position.z - x * this.sin + z * this.cos; }

  /** Soft surface: feet press it down exactly, then it rings back like jelly. */
  private press(index: number, node: Group, depth: number, height: number, dt: number) {
    const spring = this.springs[index], hit = depth > 0;
    if (hit) { spring.dent = depth; spring.speed = -depth * 9; }
    else {
      for (let left = Math.min(dt, .1); left > 0; left -= 1 / 60) {
        const step = Math.min(left, 1 / 60);
        spring.speed += (-420 * spring.dent - 11 * spring.speed) * step; spring.dent += spring.speed * step;
      }
    }
    const fresh = hit && !spring.pressed; spring.pressed = hit;
    const y = Math.max(.35, 1 - spring.dent / height);
    node.scale.set(1 + (1 - y) * .16, y, 1 + (1 - y) * .16);
    return fresh;
  }

  update(ride: ParkRideRuntime, visitors: readonly ParkVisitor[], dt: number) {
    this.clock += dt;
    const { moving } = this.model, spot = this.spot;
    switch (this.ride.key) {
      case 'slide': {
        let depth = 0;
        for (const id of ride.slots) if (id >= 0 && visitors[id].phase === 'riding' && visitors[id].progress > .78) depth = Math.max(depth, slideCushion.top - visitors[id].y);
        if (this.press(0, moving[0], depth > .02 ? depth : 0, slideCushion.top - plotTop, dt)) {
          this.puffs.dust(this.worldX(slideCushion.x, slideCushion.z), .5, this.worldZ(slideCushion.x, slideCushion.z), .9, 6);
        }
        break;
      }
      case 'trampoline':
        for (let s = 0; s < moving.length; s++) {
          const id = ride.slots[s], rider = id >= 0 && visitors[id].phase === 'riding' ? visitors[id] : undefined;
          const depth = rider ? bounce.top - rider.y : 0;
          if (this.press(s, moving[s], depth > .01 ? depth : 0, bounce.top - bounce.bottom, dt) && s % 2 === 0) {
            const at = bounceSpot(s); this.puffs.dust(this.worldX(at.x, at.z), bounce.top - .1, this.worldZ(at.x, at.z), .5, 3);
          }
        }
        break;
      case 'teacups': {
        const t = ride.progress, whirl = Math.sin(t * Math.PI);
        for (let i = 0; i < 3; i++) {
          const orbit = teacupOrbit(i, t);
          moving[i].position.set(Math.sin(orbit) * teacups.orbit, 0, Math.cos(orbit) * teacups.orbit);
          moving[i].rotation.y = orbit + teacupSpin(i, t);
        }
        // The teapot simmers, and boils over while the cups are flying round.
        const simmer = .25 + whirl; moving[3].position.y = 1.54 + Math.abs(Math.sin(this.clock * (5 + whirl * 9))) * .09 * simmer;
        moving[3].rotation.z = Math.sin(this.clock * 7) * .07 * simmer;
        this.timer -= dt * (1 + whirl * 2.5);
        if (this.timer <= 0) { this.timer = .8; this.puffs.steam(this.worldX(1.22, 0), 2.05, this.worldZ(1.22, 0)); }
        break;
      }
      case 'ferris': {
        moving[0].rotation.z = ride.angle;
        for (let i = 1; i < moving.length; i++) {
          ferrisPivot(ride.angle + (i - 1) * TAU / this.ride.capacity, spot);
          moving[i].position.set(spot.x, spot.y, spot.z); moving[i].rotation.z = Math.sin(this.clock * 1.7 + i) * .035;
        }
        break;
      }
      case 'bumper': {
        const time = ride.progress * bumper.seconds;
        for (let i = 0; i < moving.length; i++) {
          bumperCar(i, ride.progress, spot); moving[i].position.set(spot.x, 0, spot.z); moving[i].rotation.y = spot.yaw;
          let squash = 0;
          for (const hit of bumperHits) if ((hit.a === i || hit.b === i) && time >= hit.time && time < hit.time + .4)
            squash = Math.max(squash, Math.exp(-(time - hit.time) * 9) * Math.cos((time - hit.time) * 26) * .2 * hit.power);
          moving[i].scale.set(1 + squash * .5, 1 - squash, 1 + squash * .5);
        }
        if (ride.occupied && time > this.last) for (const hit of bumperHits) if (hit.time > this.last && hit.time <= time && hit.power > .35)
          this.puffs.dust(this.worldX(hit.x, hit.z), .62, this.worldZ(hit.x, hit.z), .18, 5, 0xffffff);
        this.last = time;
        break;
      }
      case 'swings': {
        const t = ride.progress, lift = chairLift(t), n = this.ride.capacity, crown = moving[0];
        crown.position.y = chairs.height + chairs.rise * lift; crown.rotation.set(0, chairTurn(t), Math.atan(chairs.wave * lift), 'ZYX');
        for (let i = 0; i < n; i++) {
          chairSeat(i, n, t, spot);
          const chain = moving[1 + i], seat = moving[1 + n + i], s = Math.sin(spot.yaw), c = Math.cos(spot.yaw);
          chain.position.set(s * chairs.ring, crown.position.y + s * chairs.ring * chairs.wave * lift, c * chairs.ring);
          const out = Math.hypot(spot.x, spot.z) - chairs.ring, down = chain.position.y - spot.y;
          chain.rotation.y = spot.yaw; chain.rotation.x = -Math.atan2(out, down); chain.scale.y = Math.hypot(out, down) / chairs.chain;
          seat.position.set(spot.x, spot.y, spot.z); seat.rotation.y = spot.yaw;
        }
        break;
      }
      case 'stage': {
        const playing = clamp01(ride.occupied), beat = ride.angle, f = beat - Math.floor(beat), kick = Math.exp(-f * 5) * playing, side = Math.floor(beat) % 2;
        // Tiles stand .05 proud of the deck; pressed ones must stay visible.
        moving[0].position.y = -.035 * (side ? kick : 0); moving[1].position.y = -.035 * (side ? 0 : kick);
        for (const i of [2, 3]) moving[i].scale.set(1 + kick * .07, 1 + kick * .1 * (side === i % 2 ? 1 : .4), 1 + kick * .07);
        moving[4].position.y = plotTop + 1.95 + Math.sin(this.clock * 2.2) * .05 + kick * .12; moving[4].rotation.z = Math.sin(beat * Math.PI) * .13 * playing;
        const phrase = Math.floor(beat / 16);
        if (playing && phrase !== this.last) for (const x of [-2, 2]) this.puffs.confetti(this.worldX(x, -.9), 1.7, this.worldZ(x, -.9), 9, .75);
        this.last = phrase;
        break;
      }
    }
  }
}
