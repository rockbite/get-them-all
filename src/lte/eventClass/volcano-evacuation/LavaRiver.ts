import { DataTexture, LinearFilter, Matrix4, TSL, type Group, type Node } from 'three/webgpu';
import type { EventClassScene, EventClassContext } from '../EventClass';
import { basalt } from './Foothills';
import { loadModel } from './Model';
import { Shapes } from './Shapes';
import { clamp, ease } from './Timing';

// All distances are measured along or across the approach from the gate rim.
export const crossings = [
  { depth: 11.58, side: -0.06, width: 4.16, length: 5.55, yaw: -0.137, end: -12.25, slot: 1, margin: 1.76 },
  { depth: 41.19, side: 1.98, width: 3.61, length: 5.43, yaw: 0.17, end: 9.625, slot: 4, margin: 2.16 },
];

const halfSpan = 14,
  samples = 65;
const bed = -0.56;
// The bank texture stores offsets in the interval [-range, range].
const range = 5;
type Route = { side: number; depth: number; yaw: number };

// Follow the bus and rail headings in the skin. Stop the hot bank short
// of the road and rails even when their approach angles are adjusted.
export function channels(slots: Route[]) {
  return crossings.map(({ slot, depth, end, margin }, index) => {
    const stop = slots[slot];
    const slope = Math.tan((stop.yaw * Math.PI) / 180);
    return (x: number) => {
      const tip = clamp(1 + ((x - end) * Math.sign(end)) / 2.1);
      const width = (1.71 + 0.184 * Math.sin(x * 1.05 + (index ? 2 : 0.4))) * Math.sqrt(1 - tip * tip);
      // The back of the cable platform is a waiting area. Bend around it.
      const bend = index ? 2.56 * ease((0.85 - x) / 3.36) - 1.81 * ease((x - 4) / 4.3) : -1.29 * ease((-x - 4) / 6);
      const center = bend + 0.4 * Math.sin(x * 0.72) + 0.16 * Math.cos(x * 1.58);
      const limit = stop.depth - slope * (x - stop.side) - margin - depth;
      return [Math.min(center, limit - width), width];
    };
  });
}
type Channels = ReturnType<typeof channels>;

// Like the harbor, each row describes both banks and a continuous liquid
// surface. A one-row map of those same edges cuts the existing plaza floor,
// preserving the shelter opening, passenger shadows and variable gate radius.
export function riverbed(terrain: Shapes, lava: Shapes, channel: Channels) {
  const data = new Uint8Array(samples * 4);
  for (const [index, crossing] of crossings.entries()) {
    const rows: number[][][] = [],
      flow: number[][][] = [];
    for (let i = 0; i < samples; i++) {
      const x = halfSpan * ((2 * i) / (samples - 1) - 1);
      const [center, width] = channel[index](x);
      const edge = (offset: number, k: number) => {
        const byte = Math.round(clamp((offset + range) / (2 * range)) * 255);
        data[4 * i + 2 * index + k] = byte;
        return crossing.depth + byte * ((2 * range) / 255) - range;
      };
      const a = edge(center - width, 0),
        b = edge(center + width, 1);
      if (a === b && Math.abs(x) > Math.abs(crossing.end)) continue;
      const lip = Math.min(1, b - a);
      const shade = 1 - 0.33 * ease((crossing.width * 0.5 + 0.68 - Math.abs(x - crossing.side)) / 0.88);
      // Separate normals at the waterline give a clean edge even at low zoom.
      rows.push([
        [x, -0.012, a - 0.09, 0xc19c92],
        [x, 0.001, a - 0.012 * lip, 0xbf9890],
        [x, -0.096, a + 0.114 * lip, 0xaa827c],
        [x, bed - 0.12, a + 0.186 * lip, 0x80524e],
        [x, bed - 0.12, b - 0.186 * lip, 0x80524e],
        [x, -0.096, b - 0.114 * lip, 0xaa827c],
        [x, 0.001, b + 0.012 * lip, 0xbf9890],
        [x, -0.012, b + 0.09, 0xc19c92],
      ]);
      flow.push([
        [x, bed, a + 0.08 * lip, 0xf84806, 1.17 * shade],
        [x, bed, a + 0.479 * lip, 0xff6a03, 1.31 * shade],
        [x, bed, b - 0.425 * lip, 0xff7906, 1.27 * shade],
        [x, bed, b - 0.08 * lip, 0xf64b06, 1.16 * shade],
      ]);
    }
    const extend = (row: number[][], x: number) => row.map(([, ...rest]) => [x, ...rest]);
    for (const [model, strip] of [
      [terrain, rows],
      [lava, flow],
    ] as const)
      model.strip(index === 0 ? [...strip, extend(strip[strip.length - 1], 256)] : [extend(strip[0], -256), ...strip]);
    // Fixed outcrops belong to the riverbed. The crossing covers them when
    // it opens, so they never need individual transforms or animation.
    const crusts =
      index === 0
        ? [
            [-10.2, 0.37, 0.67],
            [-7.83, -0.45, 0.34],
            [-6.41, -0.18, 0.77],
            [-3.77, 0.55, 0.47],
            [3.45, -0.42, 0.62],
            [4.68, 0.08, 0.28],
            [7.72, 0.15, 0.32],
            [9.32, -0.3, 0.76],
          ]
        : [
            [-9.56, 0.24, 0.81],
            [-8.6, -0.32, 0.34],
            [-6.26, 0.49, 0.54],
            [-3.19, -0.41, 0.31],
            [-1.78, -0.16, 0.71],
            [5.05, 0.39, 0.67],
            [6.42, -0.26, 0.3],
          ];
    for (const [x, offset, r] of crusts) {
      const [center] = channel[index](x);
      basalt(terrain, x, bed - 0.012, crossing.depth + center + offset, r, 0.106, 0x96665e);
    }
  }
  const banks = new DataTexture(data, samples, 1);
  banks.minFilter = banks.magFilter = LinearFilter;
  banks.needsUpdate = true;
  return banks;
}

export function outsideRiver(banks: DataTexture, across: Node<'float'>, depth: Node<'float'>) {
  const u = across.mul((samples - 1) / (2 * halfSpan * samples)).add(0.5);
  const banksAt = TSL.texture(banks, TSL.vec2(u, 0.5))
    .mul(2 * range)
    .sub(range);
  const near = depth.sub(crossings[0].depth),
    far = depth.sub(crossings[1].depth);
  return near
    .lessThanEqual(banksAt.r)
    .or(near.greaterThanEqual(banksAt.g))
    .and(far.lessThanEqual(banksAt.b).or(far.greaterThanEqual(banksAt.a)));
}

// Wooden plank bridges authored in Blender for the first crossing (4.16 by 5.55).
// Each copy is scaled to its crossing. The plank tops stay flush with the
// pavement, below the crowd's shadow stamps.
const authored = { width: 4.16, length: 5.55 };
export async function bridges(scene: EventClassScene, parent: Group, bytes: Uint8Array, open: () => boolean) {
  const model = await loadModel(bytes);
  try {
    if (!open()) return;
    for (const { depth, side, width, length, yaw } of crossings) {
      const placement = new Matrix4()
        .makeRotationY(yaw)
        .setPosition(side, 0, depth)
        .multiply(new Matrix4().makeScale(width / authored.width, 1, length / authored.length));
      parent.add(model.shapes('Bridge', 1, placement).part(scene, false));
    }
  } finally {
    model.dispose();
  }
}

// A waiting crowd spreads out beyond the deck. Lift only the pieces of
// crust under the lanes needed for that vehicle load. The outer shoulders
// cover overflow from the largest bus, cable car and train groups.
// No changes to the station paths, collisions or passenger transforms.
export function steppingStones(scene: EventClassScene, parent: Group, channel: Channels) {
  const shelves = [
    { crossing: 0, centers: [-6.88, -4.83, -2.91], loads: [[1, 1]] },
    { crossing: 0, centers: [-8.7], loads: [[1, 28]] },
    { crossing: 0, centers: [2.87], loads: [[2, 1]] },
    {
      crossing: 0,
      centers: [4.78],
      loads: [
        [2, 88],
        [4, 1],
      ],
    },
    {
      crossing: 0,
      centers: [6.43],
      loads: [
        [2, 150],
        [4, 185],
      ],
    },
    { crossing: 1, centers: [-0.51, 4.63, 6.54, 8.35], loads: [[4, 1]] },
    {
      crossing: 1,
      centers: [-7.65, -5.9, -4.15, -2.4],
      loads: [
        [3, 136],
        [4, 186],
      ],
    },
  ].map(({ crossing, centers, loads }) => {
    // Group lanes that rise together. Keep the staggered crossing blocks
    // separate from the fixed rocks in the exposed lava.
    const plate = new Shapes();
    for (const x of centers) {
      const [offset] = channel[crossing](x);
      const z = crossings[crossing].depth + offset;
      const edge = Array.from({ length: 14 }, (_, j) => {
        const a = (j * Math.PI) / 7;
        const rim = 1 + 0.065 * Math.sin(3 * a + x) + 0.032 * Math.cos(5 * a);
        const curve = (v: number) => rim * Math.sign(v) * Math.abs(v) ** 0.76;
        return [1.11 * curve(Math.cos(a)), -2.63 * curve(Math.sin(a))];
      });
      plate.strip(
        [
          [1, -0.03, 0x775049],
          [0.983, 0.31, 0x654849],
          [0.94, 0.387, 0x63434a],
          [0, 0.39, 0x63434a],
        ].map(([w, h, c]) => edge.map(([u, v]) => [x + u * w, h, z + v * w, c])),
        true
      );
      // Stagger and bevel the individual blocks. The bank masks their ends.
      // Keep the walking surface just below the host's foot shadows.
      for (let j = 0; j < 6; j++) {
        const near = j < 3;
        const u = near ? -0.49 : 0.49;
        const v = ((j % 3) - 1) * 1.57 + (near ? 0.18 : -0.18);
        const seed = x * 4.73 + j * 2.38;
        const tint = [0x997366, 0xb08978, 0x936c66, 0xa47c72][(Math.round(Math.abs(x * 7)) + j) % 4];
        const rim = Array.from({ length: 9 }, (_, k) => {
          const a = (k * Math.PI * 2) / 9 + 0.18 * Math.sin(seed);
          const f = (t: number) => Math.sign(t) * Math.abs(t) ** 0.61 * (1 + 0.09 * Math.sin(3 * a + seed));
          return [0.578 * f(Math.cos(a)), -0.96 * f(Math.sin(a))];
        });
        const top = 0.553 - 0.017 * (1 + Math.sin(seed));
        plate.strip(
          [
            [1, 0.23, 0.43],
            [1, top - 0.119, 0.65],
            [0.83, top - 0.022, 0.95],
            [0, top, 1.07],
          ].map(([w, y, k]) =>
            rim.map(([dx, dz]) => [x + u + dx * w, y, z + v + dz * w + 0.17 * dx * Math.sin(seed), tint, k])
          ),
          true
        );
      }
    }
    const stone = plate.part(scene, false);
    stone.name = 'Basalt crossing';
    stone.visible = false;
    stone.matrixAutoUpdate = false;
    parent.add(stone);
    return { loads, stone, start: -1 };
  });
  return (time: number, stations: EventClassContext['read']['stations']) => {
    for (const shelf of shelves) {
      let open = false;
      for (const [slot, minimum] of shelf.loads) {
        const station = stations[slot];
        if (station.state !== 'locked' && station.walkers >= minimum) open = true;
      }
      const { stone } = shelf;
      if (open !== stone.visible) {
        stone.visible = open;
        shelf.start = open ? time : -1;
      }
      if (shelf.start < 0) continue;
      const rise = ease((time - shelf.start) / 0.97);
      stone.position.y = bed - 0.6 * (1 - rise);
      stone.updateMatrix();
      if (rise === 1) shelf.start = -1;
    }
  };
}
