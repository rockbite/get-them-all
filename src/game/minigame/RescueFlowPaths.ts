import { rescueGroupNames, type RescueGroup } from './RescueGroups';
import { rescueGroupCount, type RescueLayout } from './RescueLayout';
import { rescueAdmission, rescueExitDoors } from './RescueRoutes';

export interface RescueFlowPath {
  room: number;
  /** -1 denotes a source room. */
  fromWheel: number;
  fromPort: number;
  toWheel: number;
  toPort: number;
  points: readonly (readonly number[])[];
  /** Set when only one special group can use this way on a level with several exits. */
  group?: RescueGroup;
}

/** The arrows use the same corridor connections as traffic, including the original southbound routes. */
export function rescueFlowPaths(layout: RescueLayout): RescueFlowPath[] {
  const mouth = (wheel: number, port: number) => {
    const d = layout.wheels[wheel], angle = port * Math.PI / 2, radius = d.radius + .65;
    return [d.center[0] + Math.sin(angle) * radius, d.center[1] - Math.cos(angle) * radius];
  };
  const paths: RescueFlowPath[] = [];
  layout.rooms.forEach((room, index) => {
    let fromWheel = -1, fromPort = -1;
    layout.wheels.forEach((wheel, i) => {
      if (wheel.outlets) {
        for (const outlet of wheel.outlets) if (outlet.room === index) { fromWheel = i; fromPort = outlet.port; }
      } else if (wheel.nextRoom === index) { fromWheel = i; fromPort = 2; }
    });
    const points = [fromWheel < 0 ? room.spawn : mouth(fromWheel, fromPort), ...(room.corners ?? []), mouth(room.wheel, room.port)];
    paths.push({ room: index, fromWheel, fromPort, toWheel: room.wheel, toPort: room.port,
      // Straight waypoints are not bends: reserving corner clearance around them can erase every arrow in a short passage.
      points: points.filter((point, i) => {
        if (!i || i === points.length - 1) return true;
        const a = points[i - 1], b = points[i + 1];
        const ax = point[0] - a[0], az = point[1] - a[1], bx = b[0] - point[0], bz = b[1] - point[1];
        return Math.abs(ax * bz - az * bx) > .00001 || ax * bx + az * bz < 0;
      }) });
  });
  for (const { wheel, exit } of rescueExitDoors(layout)) paths.push({ room: exit.room, fromWheel: wheel,
    fromPort: 2, toWheel: -1, toPort: -1,
    points: [mouth(wheel, 2), [exit.center[0], exit.center[1] - layout.safeRadius + .25]] });
  if (layout.exits) {
    const admits = rescueAdmission(layout), present = rescueGroupNames.filter(name => rescueGroupCount(layout, group => group === name));
    for (const path of paths) {
      const room = layout.rooms[path.room];
      const users = path.fromWheel >= 0 ? present.filter(name => admits(path.fromWheel, path.fromPort, name))
        : room.kind === 'zombies' ? [] : [room.group ?? 'survivor'];
      if (users.length === 1 && users[0] !== 'survivor') path.group = users[0];
    }
  }
  return paths;
}
