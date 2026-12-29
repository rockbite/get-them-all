import { writeFileSync } from 'node:fs';
import { validateRescueLayout, type RescueLayout } from '../../src/game/minigame/RescueLayout';

const radius = 2.5, half = radius * Math.sin(.4), reach = radius * Math.cos(.4);
const centers = [[0, -18], [7, -18], [14, -18], [7, -9], [7, 0]];
const wheels = centers.map(center => ({ center, radius, ports: [] as number[], nextRoom: -1,
  outlets: [] as { port: number; room: number }[] }));
const rooms: RescueLayout['rooms'][number][] = [];
function point(wheel: number, port: number, distance = reach) {
  const angle = port * Math.PI / 2;
  return [centers[wheel][0] + Math.sin(angle) * distance, centers[wheel][1] - Math.cos(angle) * distance];
}
function connect(from: number, out: number, to: number, into: number, corners: number[][] = []) {
  const points = [point(from, out), ...corners, point(to, into)], floor: number[][] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], vertical = Math.abs(a[0] - b[0]) < 1e-7;
    if (!vertical && Math.abs(a[1] - b[1]) > 1e-7) throw Error('Diagonal route');
    floor.push(vertical ? [a[0] - half, Math.min(a[1], b[1]), a[0] + half, Math.max(a[1], b[1])]
      : [Math.min(a[0], b[0]), a[1] - half, Math.max(a[0], b[0]), a[1] + half]);
  }
  for (const [x, z] of corners) floor.push([x - half, z - half, x + half, z + half]);
  const room = rooms.length;
  rooms.push({ kind: 'holding', floor, wheel: to, port: into, spawn: point(to, into, 3.8), count: 0,
    columns: 2, wheelCount: 0, corners });
  wheels[from].ports.push(out); wheels[from].outlets.push({ port: out, room }); wheels[to].ports.push(into);
}
connect(0, 1, 1, 3); // A → B
connect(1, 1, 2, 3); // B → C
connect(1, 2, 3, 0); // B → D
connect(2, 2, 3, 1, [[14, -9]]); // C → D
connect(3, 3, 0, 2, [[0, -9]]); // D → A quarantine return
connect(3, 2, 4, 0); // D → E
wheels[4].ports.push(2); wheels[4].outlets.push({ port: 2, room: -1 });
for (const wheel of wheels) wheel.ports.sort((a, b) => a - b);

const layout: RescueLayout = { id: 18, bounds: [-3.1, -21.1, 17.1, 8.2], wheels, rooms,
  crankDecoy: { commitSeconds: 3.6, spawns: [
    { room: 2, spawn: [6.64, -12.08], count: 1 },
    { room: 3, spawn: [10.08, -9.36], count: 1 },
  ] },
  wheelPassengers: [
    { wheel: 0, pocket: 0, kind: 'people', count: 4 },
    { wheel: 0, pocket: 3, kind: 'people', count: 4 },
    { wheel: 2, pocket: 0, kind: 'people', count: 4 },
    { wheel: 1, pocket: 0, kind: 'zombies', count: 4 },
    { wheel: 4, pocket: 1, kind: 'zombies', count: 4 },
  ],
  exit: [7, 5.5], safeRadius: 1.7, capacity: 4, walkSpeed: 3.6, maxAngularSpeed: 2.25, rewardPerSurvivor: '1' };
validateRescueLayout(layout);
writeFileSync(new URL('./base.json', import.meta.url), JSON.stringify(layout, null, 2) + '\n');
