import { parkAttraction, parkLayout } from './ParkCatalog';
import type { ParkNavigation } from './ParkNavigation';
import { parkQueueApproach, parkQueuePoint } from './ParkQueueLayout';

type Point = readonly [number, number];
export type ParkFlowPath = readonly Point[];

/** Ride connections follow visitor waypoints; the gate lanes retain their straight, orthogonal runs. */
export function parkFlowPaths(ids: readonly number[], navigation: ParkNavigation, firstQueueCount = 0): ParkFlowPath[] {
  if (!ids.length) return [];
  const paths: ParkFlowPath[] = [];
  const waypoints = new Float64Array(128);
  const walk = (a: Point, b: Point) => {
    const count = navigation.plan(...a, ...b, waypoints), path: Point[] = [a];
    for (let i = 0; i < count; i++) path.push([waypoints[i * 2], waypoints[i * 2 + 1]]);
    paths.push(path);
  };
  const connect = (a: Point, b: Point) => {
    if ((Math.abs(a[0] - b[0]) < .001 || Math.abs(a[1] - b[1]) < .001) && navigation.canConnect(...a, ...b)) {
      paths.push([a, b]); return;
    }
    const vertical: Point = [a[0], b[1]], horizontal: Point = [b[0], a[1]];
    for (const corner of [vertical, horizontal]) {
      if (navigation.canConnect(...a, ...corner) && navigation.canConnect(...corner, ...b)) {
        paths.push([a, corner, b]); return;
      }
    }
    walk(a, b);
  };
  const first = parkAttraction(ids[0]), point = { x: 0, z: 0 };
  parkQueuePoint(first, 0, point);
  const start: Point = first.queue.vertical ? [point.x, point.z] : [parkLayout.start.x, parkLayout.start.z];
  let from = start;
  for (const id of ids) {
    const a = parkAttraction(id);
    if (id !== ids[0]) {
      parkQueuePoint(a, 0, point);
      const head: Point = [point.x, point.z];
      walk(from, head);
      from = head;
    }
    connect(from, [a.position.x + a.entry.x, a.position.z + a.entry.z]);
    from = [a.position.x + a.exit.x, a.position.z + a.exit.z];
  }
  const top: Point = [parkLayout.returnX, navigation.returnZ];
  paths.push([from, [navigation.outboundX, from[1]], [navigation.outboundX, navigation.returnZ], top]);
  connect(top, [parkLayout.gate.x, parkLayout.gate.z - parkLayout.gateRadius - .4]);
  const exit: Point = [parkLayout.gate.x, parkLayout.gate.z + parkLayout.gateRadius + .9];
  if (first.queue.vertical) {
    parkQueueApproach(first, firstQueueCount, point);
    connect(exit, [point.x, exit[1]]);
    connect([point.x, exit[1]], [point.x, point.z]);
    connect([point.x, point.z], [first.position.x + first.queue.origin.x - (first.queue.columns - 1) * first.queue.spacing / 2, point.z]);
  } else connect(exit, start);
  return paths;
}
