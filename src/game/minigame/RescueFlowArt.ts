import { BufferGeometry, Color, Float32BufferAttribute, Group } from 'three/webgpu';
import type { SceneArt } from '../batch/SceneArt';
import type { RescuePuzzle } from './RescuePuzzle';
import { rescueGroups } from './RescueGroups';
import { rescueDeparturePort } from './RescueRoutes';
import { rescueFlowPaths, type RescueFlowPath } from './RescueFlowPaths';

/** Retained floor arrows share the existing ground batch: no new mesh, material or render pass. */
export class RescueFlowArt {
  readonly root = new Group();
  private readonly paths;
  private selected = -1;

  constructor(art: SceneArt, puzzle: RescuePuzzle) {
    this.paths = rescueFlowPaths(puzzle.layout).map(path => {
      const part = art.ground.part(flowArrows(path), 2);
      const own = path.group && rescueGroups[path.group];
      const idle = new Color(own ?? 0x8d9693), busy = own === undefined ? new Color(0x6c929b) : new Color(own);
      part.color.copy(idle); part.opacity = .42; part.position.y = .028;
      this.root.add(part);
      return { path, part, idle, busy };
    });
  }

  select(wheel: number) { this.selected = wheel; }

  pose(puzzle: RescuePuzzle) {
    for (const { path, part, idle, busy } of this.paths) {
      let departing = false;
      if (path.fromWheel === this.selected && this.selected >= 0) {
        const wheel = puzzle.wheels[this.selected], layout = puzzle.layout.wheels[this.selected];
        for (const actor of puzzle.actors) {
          if (actor.area !== 'wheel' || actor.wheel !== this.selected || actor.state !== 'walking' || actor.motion !== 'riding') continue;
          const angle = actor.pocket * Math.PI / 2 + wheel.angle;
          if ((layout.outlets ? rescueDeparturePort(layout, angle) : 2) !== path.fromPort) continue;
          const delta = path.fromPort * Math.PI / 2 - angle;
          if (Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < .7) { departing = true; break; }
        }
      }
      part.opacity = this.selected < 0 ? .42 : departing ? .75 : path.fromWheel === this.selected ? .5 : .27;
      part.color.copy(departing ? busy : idle);
    }
  }

  destroy() { for (const { part } of this.paths) part.dispose(); this.root.clear(); }
}

/** Solid arrow heads and stems, baked once along each straight corridor segment. */
export function flowArrows(path: Pick<RescueFlowPath, 'points'>, horizontalInset = .34) {
  const positions: number[] = [], indices: number[] = [];
  for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1], b = path.points[i], dx = b[0] - a[0], dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length < .1) continue;
    const ux = dx / length, uz = dz / length;
    // Reserve the bend itself. Independent segment spacing used to put two heads on top of one another.
    const start = i > 1 ? .95 : Math.min(.45, length / 2);
    const end = i < path.points.length - 1 ? .95 : Math.min(.45, length / 2);
    if (start + end > length + .00001) continue;
    const span = Math.max(0, length - start - end), count = Math.floor(span / 1.45) + 1;
    for (let j = 0; j < count; j++) {
      const along = (start + span / 2 + (j - (count - 1) / 2) * 1.45) / length, x = a[0] + dx * along;
      // The near wall occludes the middle of a horizontal floor strip in the shared camera.
      const z = a[1] + dz * along - (Math.abs(ux) > .99 ? horizontalInset : 0);
      const at = positions.length / 3;
      const shape = [[-.13, -.42], [.13, -.42], [.13, -.06], [.36, -.06], [0, .4], [-.36, -.06], [-.13, -.06]];
      for (const [side, forward] of shape) positions.push(x + uz * side + ux * forward, 0, z - ux * side + uz * forward);
      indices.push(at, at + 1, at + 2, at, at + 2, at + 6, at + 3, at + 4, at + 5);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3)); geometry.setIndex(indices);
  return geometry;
}
