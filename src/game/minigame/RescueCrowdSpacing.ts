import type { RescueActor, RescuePuzzle } from './RescuePuzzle';

export const rescuePersonalSpace = .56;
const fixed = (actor: RescueActor) => actor.motion === 'attacking' || actor.motion === 'bitten' || actor.motion === 'safe';

/** The campaign's shoulder-separation pass, bounded for the small rescue crowd. */
export class RescueCrowdSpacing {
  private readonly travel: Float64Array;

  constructor(private readonly puzzle: RescuePuzzle, private readonly constrain: (actor: RescueActor) => void) {
    this.travel = new Float64Array(puzzle.actors.length * 2);
  }

  solve() {
    const actors = this.puzzle.actors;
    for (let i = 0; i < actors.length; i++) {
      this.travel[i * 2] = actors[i].x - actors[i].previousX;
      this.travel[i * 2 + 1] = actors[i].z - actors[i].previousZ;
    }
    for (let pass = 0; pass < 12; pass++) {
      let overlap = 0;
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        if (a.state === 'lost') continue;
        for (let j = i + 1; j < actors.length; j++) {
          const b = actors[j];
          if (b.state === 'lost' || fixed(a) && fixed(b)) continue;
          // A blade between compartments owns their separation, rather than a push through it.
          if (a.area === 'wheel' && b.area === 'wheel' && a.wheel === b.wheel && a.pocket !== b.pocket) continue;
          let dx = a.x - b.x, dz = a.z - b.z;
          let distance = Math.hypot(dx, dz);
          if (distance >= rescuePersonalSpace) continue;
          // Mouth yielding can move someone into a pair already checked this pass.
          // Keep iterating even when that particular mouth pair is fully separated.
          overlap = Math.max(overlap, rescuePersonalSpace - distance);
          if (a.motion === 'riding' && b.motion === 'riding' && a.wheel === b.wheel && a.pocket === b.pocket
            && Math.abs(a.radial - b.radial) > .08
            && Math.max(a.radial, b.radial) > this.puzzle.layout.wheels[a.wheel].radius * .72) {
            this.yieldAtMouth(a.radial < b.radial ? a : b, a.radial < b.radial ? b : a);
            dx = a.x - b.x; dz = a.z - b.z; distance = Math.hypot(dx, dz);
            if (distance >= rescuePersonalSpace - .0005) continue;
          }
          if (distance < .000001) { dx = Math.cos(i + j); dz = Math.sin(i + j); }
          const penetration = rescuePersonalSpace - distance;
          overlap = Math.max(overlap, penetration);
          const scale = penetration / (distance < .000001 ? 1 : distance);
          // Only remove motion into a neighbour. A following row must wait, not shove its leader through the mouth.
          const inwardA = Math.max(0, -this.travel[i * 2] * dx - this.travel[i * 2 + 1] * dz);
          const inwardB = Math.max(0, this.travel[j * 2] * dx + this.travel[j * 2 + 1] * dz);
          const share = fixed(a) ? 0 : fixed(b) ? 1
            : inwardA + inwardB > .000001 ? Math.max(.2, Math.min(.8, inwardA / (inwardA + inwardB))) : .5;
          a.x += dx * scale * share; a.z += dz * scale * share;
          b.x -= dx * scale * (1 - share); b.z -= dz * scale * (1 - share);
          if (share) this.constrain(a);
          if (share < 1) this.constrain(b);
        }
      }
      if (overlap < .0005) break;
    }
  }

  private yieldAtMouth(rear: RescueActor, front: RescueActor) {
    const center = this.puzzle.layout.wheels[rear.wheel].center;
    const ux = (rear.x - center[0]) / rear.radial, uz = (rear.z - center[1]) / rear.radial;
    const dx = rear.x - front.x, dz = rear.z - front.z, along = dx * ux + dz * uz;
    const retreat = Math.min(rear.radial - .8,
      along + Math.sqrt(Math.max(0, along * along + rescuePersonalSpace ** 2 - dx * dx - dz * dz)));
    if (retreat <= 0) return;
    rear.x -= ux * retreat; rear.z -= uz * retreat;
    this.constrain(rear);
  }
}
