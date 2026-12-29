import { writeFileSync } from 'node:fs';
import { validateRescueLayout, type RescueLayout } from '../../../src/game/minigame/RescueLayout';

const centers = [[0, -14], [-7, -7], [0, -7], [7, -7], [0, 0]];
const halfWidth = .9735458557716263, mouthDepth = 2.3026524850072128;
const routes = [
  { from: 0, out: 2, to: 2, into: 0, corners: [] },
  { from: 2, out: 3, to: 1, into: 1, corners: [] },
  { from: 1, out: 2, to: 4, into: 3, corners: [[-7, 0]] },
  { from: 4, out: 1, to: 3, into: 2, corners: [[7, 0]] },
  { from: 3, out: 0, to: 0, into: 1, corners: [[7, -14]] },
  { from: 2, out: 2, to: 4, into: 0, corners: [] },
  { from: 3, out: 3, to: 2, into: 1, corners: [] },
];
const mouth = (wheel: number, port: number, radius = mouthDepth) => {
  const [x, z] = centers[wheel];
  return [[x, z - radius], [x + radius, z], [x, z + radius], [x - radius, z]][port];
};
function floor(points: number[][]) {
  return points.slice(1).map((b, i) => {
    const a = points[i], lo = i > 0 ? halfWidth : 0, hi = i < points.length - 2 ? halfWidth : 0;
    if (a[1] === b[1]) {
      const sign = Math.sign(b[0] - a[0]);
      return [Math.min(a[0] - sign * lo, b[0] + sign * hi), a[1] - halfWidth,
        Math.max(a[0] - sign * lo, b[0] + sign * hi), a[1] + halfWidth];
    }
    if (a[0] !== b[0]) throw Error('Nonorthogonal route');
    const sign = Math.sign(b[1] - a[1]);
    return [a[0] - halfWidth, Math.min(a[1] - sign * lo, b[1] + sign * hi),
      a[0] + halfWidth, Math.max(a[1] - sign * lo, b[1] + sign * hi)];
  });
}
export const layout: RescueLayout = {
  id: 15, bounds: [-10.1, -17.1, 10.1, 7.8],
  wheels: centers.map((center, i) => {
    const outlets = routes.flatMap((r, room) => r.from === i ? [{ port: r.out, room }] : []);
    if (i === 4) outlets.push({ port: 2, room: -1 });
    const ports = [...new Set([...outlets.map(o => o.port), ...routes.filter(r => r.to === i).map(r => r.into)])].sort();
    return { center, radius: 2.5, ports, nextRoom: -1, outlets };
  }),
  rooms: routes.map(r => ({ kind: 'holding', floor: floor([mouth(r.from, r.out), ...r.corners, mouth(r.to, r.into)]),
    wheel: r.to, port: r.into, spawn: mouth(r.to, r.into, 3.8), count: 0, columns: 2,
    wheelCount: 0, corners: r.corners })),
  counterRotationPairs: [[0, 4], [1, 3]], wheelPassengers: [{ wheel: 0, pocket: 0, kind: 'people', count: 4 }],
  exit: [0, 5.5], safeRadius: 1.7, capacity: 4, walkSpeed: 3.6, maxAngularSpeed: 2.25, rewardPerSurvivor: '1',
};
validateRescueLayout(layout);
writeFileSync(new URL('./base.json', import.meta.url), JSON.stringify(layout, null, 2) + '\n');
