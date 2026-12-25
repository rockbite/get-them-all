import { parkAttraction, parkAttractions, parkLayout } from './ParkCatalog';
import type { ParkNavigation } from './ParkNavigation';

type Point = readonly [number, number];
export type ParkFlowPath = readonly Point[];
const outsideX = Math.min(...parkAttractions.map(a => a.position.x - a.footprint.width / 2)) - .8;

/** Signposted lanes use straight runs and right-angle junctions, never the crowd's local avoidance curves. */
export function parkFlowPaths(ids: readonly number[], navigation: ParkNavigation): ParkFlowPath[] {
  if (!ids.length) return [];
  const paths: ParkFlowPath[] = [];
  const connect = (a: Point, b: Point) => {
    if (Math.abs(a[0] - b[0]) < .001 || Math.abs(a[1] - b[1]) < .001) { paths.push([a, b]); return; }
    const vertical: Point = [a[0], b[1]], horizontal: Point = [b[0], a[1]];
    for (const corner of [vertical, horizontal]) {
      if (navigation.canConnect(...a, ...corner) && navigation.canConnect(...corner, ...b)) {
        paths.push([a, corner, b]); return;
      }
    }
    // A large attraction can block both elbows; its outer walking lane stays straight.
    paths.push([a, [outsideX, a[1]], [outsideX, b[1]], b]);
  };
  const start: Point = [parkLayout.start.x, parkLayout.start.z];
  let from = start;
  for (const id of ids) {
    const a = parkAttraction(id);
    connect(from, [a.position.x + a.entry.x, a.position.z + a.entry.z]);
    from = [a.position.x + a.exit.x, a.position.z + a.exit.z];
  }
  const top: Point = [parkLayout.returnX, navigation.returnZ];
  connect(from, top);
  connect(top, [parkLayout.gate.x, parkLayout.gate.z - parkLayout.gateRadius - .4]);
  connect([parkLayout.gate.x, parkLayout.gate.z + parkLayout.gateRadius + .9], start);
  return paths;
}
