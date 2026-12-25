import type { RescueLayout, RescueRoomLayout } from '../../src/game/minigame/RescueLayout';
import type { PuzzleTopology } from './topology';

/** Compact layered-tree placement, with shared orthogonal passages and fixed-size doors. */
export function buildVisualLayout(topology: PuzzleTopology, id: number): RescueLayout {
  const radius = 2.5, edge = Math.cos(.4) * radius, half = Math.sin(.4) * radius;
  const children = topology.nodes.map((_, i) => topology.nodes.flatMap((node, j) => node.parent === i ? [j] : []));
  const positions = topology.nodes.map(() => [0, 0]);
  const root = topology.nodes.findIndex(node => node.parent === -1);
  let leaf = 0;
  const place = (i: number, depth: number) => {
    for (const child of children[i]) place(child, depth + 1);
    positions[i] = [children[i].length ? children[i].reduce((sum, child) => sum + positions[child][0], 0) / children[i].length : leaf++ * 10.8, depth ? -depth * 8 : 0];
  };
  place(root, 0);
  const centerX = positions[root][0];
  for (const point of positions) point[0] -= centerX;
  const rooms: RescueRoomLayout[] = [];
  const northRooms: number[] = [];
  const wheels = topology.nodes.map((node, i) => ({ center: positions[i], radius,
    ports: [0, ...(node.right ? [1] : []), 2, ...(node.left ? [3] : [])], nextRoom: -1 }));
  topology.nodes.forEach((node, i) => {
    const [x, z] = positions[i], rows = Math.ceil(node.people / 2);
    northRooms[i] = rooms.length;
    if (!children[i].length) {
      const depth = Math.max(3.1, 1.6 + (rows - 1) * .75);
      rooms.push({ kind: 'people', floor: [[x - 1.3, z - edge - depth, x + 1.3, z - edge]],
        wheel: i, port: 0, spawn: [x, z - edge - .9 - (rows - 1) * .75 + .375], count: node.people, columns: 2 });
    } else {
      const band = z - 4, xs = children[i].map(child => positions[child][0]);
      const floor: number[][] = [[x - half, band - .8, x + half, z - edge]];
      for (const child of children[i]) floor.push([positions[child][0] - half, positions[child][1] + edge,
        positions[child][0] + half, band + .8]);
      floor.push([Math.min(x, ...xs) - half, band - .8, Math.max(x, ...xs) + half, band + .8]);
      rooms.push({ kind: 'holding', floor, wheel: i, port: 0, spawn: [x, z - edge - 1.1],
        count: node.people, columns: 2, corners: [...new Set([...xs, x])].map(px => [px, band]) });
    }
    for (const side of [-1, 1]) {
      const count = side === -1 ? node.left : node.right;
      if (!count) continue;
      rooms.push({ kind: 'zombies', floor: [[x + (side < 0 ? -5.1 : edge), z - 1.3,
        x + (side < 0 ? -edge : 5.1), z + 1.3]], wheel: i, port: side < 0 ? 3 : 1,
        spawn: [x + side * 3.7, z], count, columns: 2 });
    }
  });
  topology.nodes.forEach((node, i) => { wheels[i].nextRoom = node.parent < 0 ? -1 : northRooms[node.parent]; });
  const points = rooms.flatMap(room => room.floor.flatMap(rect => [[rect[0], rect[1]], [rect[2], rect[3]]]));
  for (const [x, z] of positions) points.push([x - radius - .3, z - radius - .3], [x + radius + .3, z + radius + .3]);
  points.push([-2, 7.5], [2, 7.5]);
  const bounds = [Math.min(...points.map(p => p[0])) - .3, Math.min(...points.map(p => p[1])) - .3,
    Math.max(...points.map(p => p[0])) + .3, Math.max(...points.map(p => p[1])) + .3];
  if (bounds[2] - bounds[0] > 34 || bounds[3] - bounds[1] > 40) throw Error('Generated board exceeds the no-scroll size limit');
  return { id, bounds, wheels, rooms, exit: [0, 5.5], safeRadius: 1.7, capacity: 4, walkSpeed: 3.6, rewardPerSurvivor: '1' };
}
