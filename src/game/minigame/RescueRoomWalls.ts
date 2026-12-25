import { BarrierRun } from '../gate/BarrierGeometry';
import type { SceneSettings } from '../settings';
import { rescueRoomFloor, type RescueLayout } from './RescueLayout';
import { rescueMouthHalfAngle } from './RescueTraffic';
import { rescueExitDoors, rescueRoomMouths } from './RescueRoutes';

/** Boundary of the same room-floor union used by movement, with physical door mouths cut out. */
export function rescueRoomWalls(layout: RescueLayout, settings: SceneSettings) {
  const runs: BarrierRun[] = [];
  const add = (x: number, z: number, endX: number, endZ: number) => {
    if (Math.hypot(endX - x, endZ - z) < .00001) return;
    const run = new BarrierRun(1);
    run.x = x; run.z = z; run.length = Math.hypot(endX - x, endZ - z); run.angle = Math.atan2(endZ - z, endX - x);
    run.height = settings.wallHeight * .85; run.thickness = settings.wallThickness; run.bevel = .055;
    runs.push(run);
  };
  for (let index = 0; index < layout.rooms.length; index++) {
    const room = layout.rooms[index];
    const floor = rescueRoomFloor(room), mouths = rescueRoomMouths(layout, index);
    const openings = mouths.map(({ wheel: i, port }) => {
      const wheel = layout.wheels[i], angle = port * Math.PI / 2;
      const edge = Math.cos(rescueMouthHalfAngle) * wheel.radius, half = Math.sin(rescueMouthHalfAngle) * wheel.radius;
      return { x: wheel.center[0] + Math.sin(angle) * edge, z: wheel.center[1] - Math.cos(angle) * edge, half, vertical: port % 2 !== 0 };
    });
    const xs = [...new Set(floor.flatMap(r => [r[0], r[2]]))];
    const zs = [...new Set(floor.flatMap(r => [r[1], r[3]]))];
    for (const mouth of openings) (mouth.vertical ? zs : xs).push((mouth.vertical ? mouth.z : mouth.x) - mouth.half,
      (mouth.vertical ? mouth.z : mouth.x) + mouth.half);
    xs.sort((a, b) => a - b); zs.sort((a, b) => a - b);
    const inside = (x: number, z: number) => floor.some(r => x > r[0] && x < r[2] && z > r[1] && z < r[3]);
    const wall = (x: number, z: number, ex: number, ez: number) => {
      const cx = (x + ex) / 2, cz = (z + ez) / 2, vertical = x === ex;
      if (openings.some(m => m.vertical === vertical && Math.abs((vertical ? cx - m.x : cz - m.z)) < .0001
        && Math.abs(vertical ? cz - m.z : cx - m.x) < m.half - .00001)) return;
      add(x, z, ex, ez);
    };
    for (let ix = 0; ix < xs.length - 1; ix++) for (let iz = 0; iz < zs.length - 1; iz++) {
      const x = xs[ix], ex = xs[ix + 1], z = zs[iz], ez = zs[iz + 1], cx = (x + ex) / 2, cz = (z + ez) / 2;
      if (ex - x < .00001 || ez - z < .00001 || !inside(cx, cz)) continue;
      if (!inside(x - .00001, cz)) wall(x, z, x, ez);
      if (!inside(ex + .00001, cz)) wall(ex, z, ex, ez);
      if (!inside(cx, z - .00001)) wall(x, z, ex, z);
      if (!inside(cx, ez + .00001)) wall(x, ez, ex, ez);
    }
  }
  for (const { wheel: index, exit } of rescueExitDoors(layout)) {
    const wheel = layout.wheels[index];
    const half = Math.sin(rescueMouthHalfAngle) * wheel.radius, edge = Math.cos(rescueMouthHalfAngle) * wheel.radius;
    for (const side of [-1, 1]) add(wheel.center[0] + side * half, wheel.center[1] + edge,
      exit.center[0] + side * half, exit.center[1] - layout.safeRadius - .15);
  }
  // Merge grid edges before baking so a continuous wall has no bevel seams at rectangle joins.
  runs.sort((a, b) => a.angle - b.angle
    || Math.round((a.angle ? a.x : a.z) * 1e6) - Math.round((b.angle ? b.x : b.z) * 1e6)
    || (a.angle ? a.z - b.z : a.x - b.x));
  const merged: BarrierRun[] = [];
  for (const run of runs) {
    const previous = merged[merged.length - 1], vertical = run.angle !== 0;
    if (previous && Math.abs(previous.angle - run.angle) < .00001
      && Math.abs(vertical ? previous.x - run.x : previous.z - run.z) < .00001
      && (vertical ? run.z - previous.z : run.x - previous.x) <= previous.length + .00001) {
      previous.length = Math.max(previous.length, (vertical ? run.z - previous.z : run.x - previous.x) + run.length);
    } else merged.push(run);
  }
  return merged;
}
