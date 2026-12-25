import { Shapes } from './Shapes';

const red = 0xff4c31,
  flame = 0xff7132,
  saffron = 0xffcf31;
const cream = 0xfff8e7,
  navy = 0x27314b,
  steel = 0x576687;

// Nose to tail, with the same sections defining the windscreen, belly and pillars.
// A narrow stripe at the waterline continues around the nose below the glazing.
function cabin() {
  const arc = [
    // Height fraction, width fraction, paint, glass
    [0, 0, 0x8e2430],
    [0.046, 0.58, 0xbb2630],
    [0.161, 0.87, red],
    [0.176, 0.884, saffron],
    [0.239, 0.94, saffron],
    [0.252, 0.948, cream],
    [0.337, 0.985, cream],
    [0.351, 0.99, red, navy],
    [0.4, 1, red, 0x123658],
    [0.655, 0.993, red, 0x2177af],
    [0.752, 0.96, red, 0x32bcdf],
    [0.82, 0.914, red, 0x85eaff],
    [0.879, 0.841, flame, 0x348bb7],
    [0.912, 0.758, flame, navy],
    [0.933, 0.691, flame],
    [0.977, 0.482, flame],
    [0.995, 0.244, red],
  ];
  const sections = [
    // X, keel, crown, half beam, viewport
    [-1.48, -0.162, -0.162, 0, 0],
    [-1.453, -0.282, 0.014, 0.224, 1],
    [-1.37, -0.383, 0.219, 0.358, 1],
    [-1.215, -0.471, 0.47, 0.531, 1],
    [-1.04, -0.546, 0.631, 0.632, 1],
    [-0.847, -0.583, 0.736, 0.683, 1],
    [-0.615, -0.6, 0.79, 0.71, 1],
    [-0.587, -0.601, 0.793, 0.711, 0],
    [-0.505, -0.606, 0.8, 0.713, 0],
    [-0.48, -0.607, 0.801, 0.714, 2],
    [-0.097, -0.607, 0.807, 0.717, 2],
    [-0.071, -0.606, 0.807, 0.717, 0],
    [0.462, -0.564, 0.789, 0.703, 0],
    [0.727, -0.441, 0.735, 0.637, 0],
    [0.925, -0.243, 0.69, 0.505, 0],
    [1.12, 0.082, 0.6, 0.301, 0],
    [1.27, 0.283, 0.493, 0.101, 0],
    [1.32, 0.39, 0.39, 0, 0],
  ];
  return new Shapes().strip(
    sections.map(([x, low, high, width, pane]) => {
      const ring: number[][] = [];
      for (let j = 0; j < arc.length * 2 - 1; j++) {
        const rear = j < arc.length;
        const [h, w, paint, glass] = arc[rear ? j : arc.length * 2 - j - 1];
        const windshield = pane === 1 && !glass && h > 0.92;
        const glint = pane === 1 && h > 0.751 && h < 0.94 && Math.abs(x + 0.92 + (h - 0.8) * 1.96) < 0.102;
        const color = glint ? 0xc4faff : windshield ? (h > 0.99 ? navy : 0x52bde2) : pane && glass ? glass : paint;
        ring.push([x, low + h * (high - low), (rear ? -w : w) * width, color]);
      }
      return ring;
    }),
    true
  );
}

export function tanker() {
  const hull = cabin();
  hull.coach(
    [
      [-1.573, -0.245, 0, 0, 0xfffac6],
      [-1.554, -0.245, 0.083, 0.111, 0xfff292],
      [-1.53, -0.245, 0.107, 0.144, cream],
      [-1.469, -0.245, 0.133, 0.176, navy],
      [-1.332, -0.245, 0.138, 0.194, red],
    ],
    9,
    0.85
  );
  // Tapered boom with safety bands, swept tail fin and stabilizer.
  hull
    .coach(
      [
        [0.81, 0.27, 0.34, 0.36, 0xb92620],
        [1.16, 0.361, 0.25, 0.248, red],
        [1.63, 0.412, 0.194, 0.205, red],
        [1.65, 0.414, 0.193, 0.203, cream],
        [1.82, 0.427, 0.18, 0.189, cream],
        [1.84, 0.43, 0.179, 0.187, red],
        [2.02, 0.449, 0.173, 0.172, red],
        [2.04, 0.45, 0.172, 0.171, cream],
        [2.21, 0.467, 0.16, 0.155, cream],
        [2.23, 0.47, 0.159, 0.154, red],
        [2.993, 0.56, 0.115, 0.088, flame],
        [3.09, 0.56, 0, 0, flame],
      ],
      10,
      0.85
    )
    .shell(
      [
        [0.041, 2.66, 2.775, 0.035, 0.024, red],
        [0.173, 2.61, 2.862, 0.057, 0.04, red],
        [0.58, 2.576, 3.006, 0.104, 0.077, red],
        [1.093, 2.864, 3.178, 0.077, 0.059, flame],
        [1.113, 2.883, 3.186, 0.075, 0.058, saffron],
        [1.246, 2.994, 3.208, 0.055, 0.037, saffron],
        [1.272, 3.046, 3.152, 0.003, 0.002, saffron],
      ],
      2
    );
  const wing = new Shapes().coach(
    [
      [-0.762, 0.012, 0, 0, red],
      [-0.715, 0.015, 0.054, 0.143, saffron],
      [-0.592, 0.005, 0.061, 0.187, saffron],
      [-0.572, 0.004, 0.063, 0.19, red],
      [0, 0, 0.08, 0.231, red],
      [0.572, 0.004, 0.063, 0.19, red],
      [0.592, 0.005, 0.061, 0.187, saffron],
      [0.715, 0.015, 0.054, 0.143, saffron],
      [0.762, 0.012, 0, 0, red],
    ],
    6,
    0.82
  );
  hull.mount(wing, 2.304, 0.52, 0, Math.PI / 2);
  // Rotor gearbox sits between the two engine intakes.
  hull.turn(
    [
      [0.74, 0.408, 0x871f32],
      [0.84, 0.362, red],
      [0.966, 0.288, flame],
      [0.99, 0.211, cream],
      [1.01, 0.156, steel],
      [1.025, 0.085, navy],
      [1.182, 0.075, navy],
    ],
    12
  );
  for (const sign of [-1, 1]) {
    const turbine = new Shapes().coach(
      [
        [-0.38, 0.014, 0, 0, navy],
        [-0.4, 0.014, 0.107, 0.09, navy],
        [-0.413, 0.014, 0.143, 0.131, cream],
        [-0.37, 0.014, 0.184, 0.16, cream],
        [-0.31, 0.014, 0.194, 0.17, red],
        [0.148, 0.002, 0.18, 0.166, red],
        [0.466, -0.04, 0.12, 0.122, red],
        [0.48, -0.04, 0.116, 0.119, steel],
        [0.567, -0.037, 0.101, 0.108, navy],
        [0.568, -0.037, 0, 0, navy],
      ],
      9,
      0.83
    );
    hull.mount(turbine, 0.226, 0.76, 0.389 * sign);
    // A painted rescue mark follows the cabin taper.
    const mark = new Shapes()
      .box(cream, 0, 0, 0, 0.184, 0.531, 0.037)
      .box(cream, -0.179, 0, 0, 0.175, 0.181, 0.037)
      .box(cream, 0.179, 0, 0, 0.175, 0.181, 0.037);
    hull.mount(mark, 0.281, 0.182, 0.704 * sign, 0.075 * sign, -0.093 * sign);
    const skid = new Shapes().coach(
      [
        [-1.171, 0.165, 0, 0, saffron],
        [-1.136, 0.151, 0.064, 0.062, saffron],
        [-1.016, 0.041, 0.067, 0.066, saffron],
        [-0.931, 0.017, 0.066, 0.066, navy],
        [-0.774, 0, 0.063, 0.063, navy],
        [0.792, 0, 0.064, 0.064, navy],
        [0.938, 0.04, 0.061, 0.06, navy],
        [0.97, 0.048, 0, 0, navy],
      ],
      7,
      1
    );
    hull.mount(skid, 0, -0.87, sign * 0.754);
    for (const x of [-0.695, 0.625]) hull.box(steel, x, -0.602, sign * 0.593, 0.116, 0.643, 0.096, 0, -0.543 * sign);
  }
  // Emergency water tank and a recessed circular outlet between the skids.
  hull
    .shell(
      [
        [-0.795, -0.58, 0.518, 0.227, 0.184, navy],
        [-0.766, -0.739, 0.61, 0.365, 0.25, 0x098abc],
        [-0.732, -0.818, 0.677, 0.432, 0.316, 0x1ed2f1],
        [-0.561, -0.863, 0.688, 0.458, 0.336, 0x6af6fc],
        [-0.538, -0.854, 0.684, 0.457, 0.336, cream],
        [-0.386, -0.776, 0.562, 0.357, 0.28, cream],
      ],
      3
    )
    .turn(
      [
        [-0.86, 0, 0x11213e],
        [-0.86, 0.282, 0x07305f],
        [-0.862, 0.338, cream],
        [-0.813, 0.376, steel],
        [-0.74, 0.382, navy],
      ],
      12
    );
  return hull;
}

export const bladeRadius = 2.435;

export function rotor(tail: boolean) {
  const blades = new Shapes();
  const chord = tail ? 0.206 : 0.106;
  const blade = new Shapes().coach(
    [
      [0.096, 0, 0.027, 0.051, steel],
      [0.379, 0, 0.041, 0.075, steel],
      [0.576, 0, 0.036, chord * 1.12, navy],
      [2.11, 0.024, 0.027, chord, navy],
      [2.124, 0.025, 0.027, chord, saffron],
      [2.368, 0.039, 0.026, chord * 0.89, saffron],
      [bladeRadius, 0.055, 0, 0, saffron],
    ],
    6,
    0.62
  );
  for (let i = 0; i < 3; i++) blades.mount(blade, 0, 0, 0, (i * Math.PI * 2) / 3);
  blades.turn(
    [
      [-0.09, 0, navy],
      [-0.066, 0.18, navy],
      [0.046, 0.215, steel],
      [0.101, 0.191, tail ? cream : red],
      [0.14, 0.122, tail ? cream : flame],
      [0.152, 0, cream],
    ],
    tail ? 8 : 12
  );
  return blades;
}
