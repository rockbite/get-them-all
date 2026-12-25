import { DataTexture, LinearFilter, Matrix4, Mesh, MeshBasicNodeMaterial, TSL, type Object3D } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import type { LightPools } from './LightPools';
import { Shapes } from './Shapes';

const mint = 0x63bdb1;
const ivory = 0xf6f2ee,
  stone = 0xb9b7be,
  glass = 0x42536a,
  coral = 0xff6850;

// One retained group for the inset runway lights and the low desert silhouettes at the edges.
function verge(scene: EventClassScene, pools: LightPools) {
  const s = new Shapes();
  const vergeX = 6.38;
  const lights = (side: number) => (side > 0 ? [4.4, 15, 22, 36, 42, 54] : [5.5, 11.5, 25, 31, 45, 51]);
  for (const side of [-1, 1]) {
    for (const z of lights(side)) {
      const x = side * vergeX;
      s.mount(
        new Shapes().turn(
          [
            [0, 0.209, 0x675b76],
            [0.09, 0.186, 0x73647b],
            [0.133, 0.147, 0xffbc54],
            [0.265, 0.113, 0xfff290],
            [0.308, 0, 0xfff290],
          ],
          7
        ),
        x,
        0,
        z
      );
    }
    for (const depth of side < 0 ? [13.4, 42.9] : [18.9, 38.8]) {
      const x = side * 6.56;
      const rock = 0x9f899d,
        shadow = 0x877891;
      s.oval(rock, x, 0.15, depth, 0.46, 0.33, 0.43, 6)
        .oval(shadow, x - 0.46, 0.09, depth + 0.31, 0.28, 0.19, 0.25, 5)
        .oval(rock, x + 0.35, 0.08, depth + 0.37, 0.22, 0.16, 0.19, 5);
      if (depth !== 42.9) {
        const cactus = 0x797387;
        s.oval(cactus, x, 0.67, depth, 0.148, 0.86, 0.15, 8)
          .oval(cactus, x - 0.3, 0.86, depth, 0.105, 0.33, 0.101, 8)
          .oval(cactus, x - 0.17, 0.65, depth, 0.198, 0.098, 0.096, 8)
          .oval(cactus, x + 0.26, 0.69, depth, 0.094, 0.243, 0.09, 8)
          .oval(cactus, x + 0.16, 0.54, depth, 0.17, 0.097, 0.09, 8);
      }
    }
  }
  const part = s.part(scene);
  part.name = 'Airfield verge';
  for (const side of [-1, 1]) {
    for (const z of lights(side)) {
      pools.add(part, side * vergeX, 0.047, z, 1.37, 0xff9641, 0.38, 1.28);
      pools.add(part, side * vergeX, 0.31, z, 0.53, 0xff973a);
    }
  }
  part.rotation.y = Math.atan2(scene.approachAxis.x, scene.approachAxis.z);
  return part;
}

const trim = 0xe4c4b0,
  rubber = 0x322e48,
  gold = 0xff933c,
  lamp = 0xffef9b;

// The same seven treads as the host walking path. A light lip at the edge of each
// step keeps the descent readable even looking down the flight from behind.
function stairs() {
  const s = new Shapes();
  for (let i = 0; i < 7; i++) {
    const y = -0.2 * (i + 1),
      z = -1.28 + ((i + 0.5) * 2.4) / 7;
    s.box(
      [0xc6aaa7, 0xb3979e, 0x9a8490, 0x877382, 0x746175, 0x635069, 0x52445c][i],
      0,
      y - 0.109,
      z,
      2.344,
      0.218,
      0.345
    ).box(0x514357, 0, y + 0.004, z + 0.139, 2.303, 0.009, 0.033);
  }
  for (const side of [-1, 1]) {
    const x = side * 1.222;
    s.box(0xaa8393, x, -0.651, 0, 0.206, 1.704, 2.62)
      .box(0xfde0cd, x, 0.215, 0, 0.228, 0.087, 2.624)
      .box(0x4c354a, side * 0.997, -0.364, -0.178, 0.076, 0.09, 2.287, 0, 0.538)
      .box(0x534357, side * 0.997, -0.552, -0.178, 0.054, 0.049, 2.287, 0, 0.538)
      .box(0x4c374b, side * 0.997, -0.117, -0.93, 0.053, 0.455, 0.056)
      .box(0x4c374b, side * 0.997, -0.99, 0.641, 0.05, 0.424, 0.055);
  }
  return s
    .box(0xc4a0ab, 0, -0.741, 1.21, 2.25, 1.983, 0.2)
    .box(0xf9d1c5, 0, 0.257, 1.23, 2.427, 0.067, 0.212)
    .box(0xb49398, 0, -0.11, -1.254, 2.368, 0.207, 0.166)
    .box(0xf5ccb6, 0, 0.014, -1.26, 2.453, 0.027, 0.186);
}

// Restrict the landscaping to small islands alongside the active stations.
function outcrop() {
  const s = new Shapes();
  for (const [x, z, k] of [
    [-0.28, 0.12, 0.35],
    [0.339, 0.07, 0.226],
    [0.164, 0.4, 0.138],
    [-0.476, 0.508, 0.092],
    [0.45, 0.344, 0.073],
  ]) {
    s.mount(
      new Shapes().turn(
        [
          [-0.014, k, 0x68516c],
          [0.322 * k, 1.078 * k, 0x98687c],
          [k, 0.642 * k, 0xbe8593],
          [k * 1.113, 0, 0xb57987],
        ],
        6
      ),
      x,
      0,
      z,
      5.4 * x,
      0.127
    );
  }
  const cactus = 0x556065;
  s.turn(
    [
      [0, 0.133, 0x47394e],
      [1.23, 0.135, cactus],
      [1.313, 0.092, 0x697472],
      [1.346, 0, 0x8b9082],
    ],
    8
  );
  for (const sign of [-1, 1]) {
    const y = sign < 0 ? 0.765 : 0.51;
    s.mount(
      new Shapes().turn(
        [
          [0, 0.091, cactus],
          [0.308, 0.089, cactus],
          [0.395, 0, 0x817f77],
        ],
        7
      ),
      sign * 0.287,
      y,
      0
    ).box(cactus, sign * 0.167, y, 0, 0.356, 0.144, 0.164, 0.26 * sign);
    for (let j = -2; j <= 2; j++)
      s.box(0x776361, sign * 0.623 + j * 0.034, 0.123, 0.384, 0.057, 0.282, 0.081, -0.58 * j, j * 0.285);
  }
  return s;
}

function dish() {
  const s = new Shapes().turn([
    [0, 0, stone],
    [0, 1.18, 0x85778c],
    [0.13, 1.18, 0xcab3b7],
    [0.29, 1.09, ivory],
    [0.31, 1.03, stone],
    [0.38, 1.022, 0xb99eac],
    [0.84, 1.01, 0xefcebc],
    [0.91, 1.01, 0xb5939e],
    [0.965, 1.07, stone],
    [1, 1.1, ivory],
    [1.09, 1.08, ivory],
    [1.12, 1.02, 0xc8b9cf],
    [1.124, 0.99, 0x847086],
    [1.124, 0.981, 0xebcbbb],
    [1.124, 0.67, stone],
    [1.12, 0, glass],
  ]);
  for (let i = 0; i < 12; i++) {
    if (i === 2) continue;
    s.mount(
      new Shapes().box(0xd79c72, 0, 0, 1.016, 0.215, 0.271, 0.046).box(lamp, 0, 0, 1.049, 0.15, 0.226, 0.039),
      0,
      0.606,
      0,
      (i * Math.PI) / 6
    );
  }
  s.oval(rubber, 0, 1.13, 0, 0.54, 0.08, 0.54)
    .box(0x8f7b8c, 0, 1.39, 0, 0.516, 0.54, 0.49)
    .mount(
      new Shapes().turn(
        [
          [-0.38, 0.148, glass],
          [-0.362, 0.184, rubber],
          [0.363, 0.184, rubber],
          [0.394, 0.146, stone],
          [0.398, 0, 0x7a6d87],
        ],
        10
      ),
      0,
      1.564,
      0,
      0,
      Math.PI / 2
    )
    .oval(rubber, 0, 1.59, 0, 0.46, 0.24, 0.26);
  s.mount(
    new Shapes().box(0x443246, 0, -0.047, 1.022, 0.289, 0.483, 0.055).box(lamp, 0.104, 0, 1.064, 0.033, 0.044, 0.033),
    0,
    0.608,
    0,
    Math.PI / 3
  );
  return s;
}

function receiver() {
  const antenna = new Shapes()
    .turn(
      [
        [-0.12, 0, glass],
        [-0.08, 0.35, stone],
        [0.07, 0.64, 0xc890a8],
        [0.27, 0.93, ivory],
        [0.53, 1.304, ivory],
        [0.595, 1.339, 0xffcecd],
        [0.622, 1.319, 0xffeee0],
        [0.619, 1.294, 0xffaa89],
        [0.55, 1.236, 0xff9277],
        [0.348, 0.91, 0xff7356],
        [0.18, 0.64, 0xed5c50],
        [0.089, 0.35, 0xba4148],
        [0.082, 0, 0x873b49],
      ],
      32
    )
    .turn(
      [
        [0.088, 0, rubber],
        [0.09, 0.293, rubber],
        [0.17, 0.266, stone],
        [0.205, 0.24, ivory],
        [0.253, 0.211, ivory],
        [0.268, 0.071, trim],
        [1.483, 0.052, trim],
        [1.542, 0, trim],
      ],
      16
    )
    .oval(0xff6339, 0, 1.485, 0, 0.144, 0.144, 0.144)
    .oval(lamp, 0, 1.552, 0, 0.131, 0.13, 0.129);
  for (let i = 0; i < 8; i++) {
    const seam = new Shapes().strip(
      [
        [0.31, 0.096],
        [0.64, 0.188],
        [0.91, 0.355],
        [1.236, 0.559],
      ].map(([r, y]) => [
        [0.008, y, r, 0xffb198],
        [-0.008, y, r, 0xffb198],
      ])
    );
    antenna.mount(seam, 0, 0, 0, (i * Math.PI) / 4);
  }
  return new Shapes().mount(antenna, 0, 1.79, 0, 2.349, 0.615);
}

function windows(s: Shapes, xs: number[], y: number, width: number, z: number, train = false) {
  for (const sign of [-1, 1]) {
    const panes = new Shapes();
    for (const center of xs) {
      const x = center * sign;
      panes
        .relief(x, y, 0, width * 0.52, 0.348, train ? gold : 0x446c70, 12, 0.34)
        .relief(x, y, 0.009, width * 0.46, 0.305, 0xffa453, 12, 0.37)
        .relief(x, y + 0.065, 0.017, width * 0.444, 0.231, 0xffe69e, 12, 0.39)
        .relief(x - 0.047 * sign, y - 0.168, 0.026, 0.188, 0.112, 0x705060, 8, 0.38)
        .relief(x + 0.026 * sign, y - 0.037, 0.034, 0.159, 0.172, 0x493850, 10)
        .relief(x + 0.064 * sign, y - 0.22, 0.038, 0.168, 0.071, 0x392e48, 8, 0.64);
    }
    s.mount(panes, 0, 0, z, sign === 1 ? 0 : Math.PI);
  }
}

// Map the cabin illustration onto the curved windscreen. Window, seat silhouettes,
// warm backlight, seals and two softbox strips all share the solid body's draw.
function windshield(s: Shapes, levels: number[][], tint: number, solo = false) {
  const end = levels.length - 1;
  const point = (u: number, v: number, paint: number, light: number, offset = 0) => {
    const h = v * end,
      j = Math.min(end - 1, Math.floor(h));
    const mix = (k: number) => levels[j][k] + (levels[j + 1][k] - levels[j][k]) * (h - j);
    const a = u * Math.PI * 0.5;
    return [
      mix(1) - mix(2) * (1 - Math.cos(a)) + offset * Math.cos(a),
      mix(0) + offset * v,
      mix(3) * Math.sin(a) + offset * Math.sin(a),
      paint,
      light,
    ];
  };
  s.strip(
    levels.map((_, j) =>
      Array.from({ length: 17 }, (_, i) => {
        const u = 1 - i * 0.125,
          v = j / end;
        const reflection = Math.exp(-((u - 0.255) ** 2 / 0.054 + (v - 0.72) ** 2 / 0.029));
        const edge = i === 0 || i === 16 || !j || j === end;
        return point(
          u,
          v,
          edge ? tint : reflection > 0.49 ? 0x608ae2 : Math.abs(u) > 0.69 ? 0x514972 : v < 0.35 ? 0x303b68 : 0x47558b,
          edge ? 1 : 0.92 + 0.52 * v + reflection * 0.67
        );
      })
    )
  );
  function patch(cx: number, cy: number, w: number, h: number, c: number, offset: number) {
    const rows = Array.from({ length: 5 }, (_, j) => {
      const a = (j - 2) * Math.PI * 0.239;
      return [1, 0, -1].map((i) =>
        point(cx + i * w * Math.cos(a), cy + h * Math.sin(a), c, 0.88 + 0.37 * Math.sin(a) + i * 0.16, offset)
      );
    });
    s.strip(rows);
  }
  if (!solo)
    for (const sign of [-1, 1]) {
      const x = sign * 0.362;
      patch(x, 0.333, 0.225, 0.234, 0x31375c, 0.023);
      patch(x, 0.396, 0.151, 0.183, 0x464670, 0.038);
      patch(x, 0.203, 0.187, 0.078, 0x30345b, 0.048);
    }
  // Curved dash below the passengers and an interior trim on the sill.
  for (const [v, w, col] of [
    [0.159, 0.031, 0x363e64],
    [0.086, 0.025, 0x726f89],
  ]) {
    s.strip([v, v + w].map((t) => Array.from({ length: 13 }, (_, i) => point(0.924 - i * 0.154, t, col, 1, 0.036))));
  }
  // The highlight tapers in both directions and follows the glass curvature.
  for (const [u, v, h, w, c] of [
    [0.255, 0.734, 0.084, 0.026, 0xf6fbff],
    [-0.614, 0.565, 0.229, 0.013, 0x91abed],
    [0.721, 0.516, 0.318, 0.016, 0x91abed],
  ]) {
    patch(u, v, w, h, c, 0.046);
  }
  return s;
}

function rocketBus() {
  const s = new Shapes().shell([
    [0.235, -2.09, 2.06, 0.642, 0.36, 0x26424b],
    [0.28, -2.21, 2.158, 0.728, 0.413, stone],
    [0.338, -2.23, 2.22, 0.771, 0.448, trim],
    [0.382, -2.227, 2.22, 0.771, 0.448, 0x367e73],
    [0.49, -2.22, 2.21, 0.759, 0.438, mint],
    [0.728, -2.195, 2.175, 0.74, 0.406, 0x73b7a9],
    [0.77, -2.19, 2.148, 0.735, 0.414, mint],
    [0.81, -2.18, 1.54, 0.724, 0.304, mint],
    [1.398, -2.131, 1.49, 0.724, 0.289, 0x71c2b3],
    [1.476, -2.105, 1.47, 0.714, 0.28, 0x437f83],
    [1.485, -2.113, 1.59, 0.72, 0.28, 0xb2e6d2],
    [1.582, -2.07, 1.55, 0.67, 0.266, 0x6fb5ac],
    [1.64, -2.011, 1.497, 0.564, 0.238, 0x94cdc3],
    [1.66, -1.967, 1.443, 0.517, 0.209, 0x7db8b1],
    [1.704, -1.804, 1.277, 0.093, 0.085, 0x82bbb4],
    [1.705, -1.79, 1.255, 0, 0, 0x83c1b8],
  ]);
  windshield(
    s,
    [
      [0.748, 2.13, 0.84, 0.723],
      [0.79, 2.155, 0.837, 0.726],
      [0.903, 2.14, 0.84, 0.732],
      [1.033, 2.1, 0.82, 0.733],
      [1.18, 2.026, 0.741, 0.733],
      [1.31, 1.931, 0.647, 0.733],
      [1.415, 1.832, 0.543, 0.726],
      [1.494, 1.712, 0.438, 0.697],
      [1.568, 1.562, 0.338, 0.61],
    ],
    mint
  );
  windows(s, [-1.647, -1.003, -0.359, 0.285, 0.929], 1.109, 0.609, 0.735);
  s.box(rubber, 2.213, 0.436, 0, 0.019, 0.062, 0.42)
    .box(lamp, 1.813, 1.453, 0, 0.055, 0.082, 0.199)
    .box(0x467e79, 0, 0.711, 0, 3.673, 0.025, 1.51)
    .box(0xa8dbbf, 0, 0.738, 0, 3.68, 0.013, 1.511);
  for (const side of [-1, 1]) {
    for (const x of [-1.339, 1.251]) {
      const tire = new Shapes().turn(
        [
          [-0.11, 0, rubber],
          [-0.099, 0.28, rubber],
          [0.037, 0.307, rubber],
          [0.114, 0.292, 0x191728],
          [0.132, 0.193, 0x261e33],
          [0.14, 0.168, 0x88748c],
          [0.175, 0.126, 0xcfc4c6],
          [0.178, 0, stone],
        ],
        12
      );
      s.mount(
        new Shapes().relief(0, 0, 0, 0.396, 0.358, 0x43827b, 14),
        x,
        0.31,
        side * 0.764,
        side < 0 ? Math.PI : 0
      ).mount(tire, x, 0.31, side * 0.72, 0, (side * Math.PI) / 2);
    }
    s.mount(
      new Shapes().coach(
        [
          [-0.514, 0.459, 0.014, 0.01, coral],
          [-0.414, 0.372, 0.116, 0.063, coral],
          [-0.15, 0.219, 0.192, 0.063, coral],
          [0.262, 0, 0.094, 0.041, coral],
        ],
        8
      ),
      -1.86,
      1.365,
      0.544 * side
    )
      .oval(gold, 2.059, 0.569, 0.606 * side, 0.162, 0.168, 0.141)
      .oval(lamp, 2.126, 0.58, 0.65 * side, 0.137, 0.119, 0.112)
      .oval(coral, -1.946, 0.527, 0.697 * side, 0.128, 0.117, 0.108);
  }
  return s;
}

function pod() {
  const s = new Shapes().coach(
    [
      [-1.84, 0.873, 0.168, 0.204, coral],
      [-1.74, 0.88, 0.524, 0.566, coral],
      [-1.496, 0.88, 0.672, 0.696, coral],
      [-1.442, 0.88, 0.684, 0.705, ivory],
      [-0.277, 0.88, 0.684, 0.713, ivory],
      [0.053, 0.88, 0.629, 0.704, ivory],
      [0.152, 0.688, 0.409, 0.657, ivory],
      [0.313, 0.564, 0.294, 0.684, ivory],
      [0.812, 0.532, 0.277, 0.672, ivory],
      [1.11, 0.537, 0.279, 0.659, ivory],
      [1.429, 0.528, 0.276, 0.534, ivory],
      [1.663, 0.483, 0.211, 0.274, trim],
      [1.813, 0.488, 0.022, 0.026, trim],
    ],
    16,
    0.86
  );
  windshield(
    s,
    [
      [0.741, 1.463, 1.536, 0.615],
      [0.819, 1.452, 1.53, 0.649],
      [0.852, 1.438, 1.513, 0.661],
      [0.904, 1.416, 1.493, 0.663],
      [1.002, 1.337, 1.424, 0.629],
      [1.093, 1.266, 1.346, 0.611],
      [1.22, 1.057, 1.131, 0.533],
      [1.366, 0.862, 0.941, 0.465],
      [1.458, 0.663, 0.739, 0.345],
      [1.514, 0.434, 0.512, 0.226],
      [1.537, 0.162, 0.247, 0.064],
    ],
    ivory,
    true
  );
  s.oval(coral, 1.698, 0.511, 0, 0.199, 0.256, 0.296)
    .oval(trim, 1.878, 0.517, 0, 0.044, 0.149, 0.16)
    .oval(coral, 1.901, 0.517, 0, 0.031, 0.118, 0.129)
    .box(coral, -0.27, 1.572, 0, 0.368, 0.069, 0.362)
    .mount(
      new Shapes().turn(
        [
          [0, 0.14, coral],
          [0.156, 0.126, 0xff2822],
          [0.207, 0.086, 0xff8138],
          [0.216, 0, lamp],
        ],
        10
      ),
      -0.27,
      1.597,
      0
    );
  for (const side of [-1, 1]) {
    const z = side * 0.836;
    s.mount(
      new Shapes().coach(
        [
          [-1.702, 0.397, 0.143, 0.125, coral],
          [-1.598, 0.397, 0.245, 0.258, coral],
          [-1.102, 0.397, 0.306, 0.29, coral],
          [-0.244, 0.397, 0.298, 0.288, coral],
          [-0.223, 0.397, 0.302, 0.291, trim],
          [-0.205, 0.397, 0.297, 0.285, ivory],
          [0.997, 0.397, 0.289, 0.272, ivory],
          [1.046, 0.397, 0.292, 0.274, trim],
          [1.094, 0.397, 0.277, 0.273, ivory],
          [1.176, 0.397, 0.238, 0.234, trim],
          [1.205, 0.397, 0.197, 0.201, gold],
          [1.218, 0.397, 0.13, 0.138, lamp],
          [1.243, 0.397, 0.01, 0.01, lamp],
        ],
        12,
        1
      ),
      0,
      0,
      z
    );
    s.box(coral, -0.58, 1.051, 0.691 * side, 0.58, 0.183, 0.038).box(
      coral,
      -0.58,
      1.05,
      0.707 * side,
      0.182,
      0.53,
      0.052,
      0,
      -side * 0.277
    );
  }
  return s;
}

function express() {
  const s = new Shapes();
  for (const x of [-3.18, -0.094]) {
    const front = x < -1 ? 1.474 : 1.152;
    const body = new Shapes().coach(
      [
        [-1.495, 0.932, 0.518, 0.504, stone],
        [-1.425, 0.942, 0.642, 0.609, ivory],
        [-1.301, 0.948, 0.685, 0.682, ivory],
        [front - 0.194, 0.948, 0.685, 0.682, ivory],
        [front - 0.038, 0.93, 0.641, 0.639, ivory],
        [front, 0.9, 0.58, 0.581, trim],
      ],
      16,
      0.546
    );
    body
      .box(gold, -0.1, 0.91, 0, 2.708, 0.739, 1.368)
      .box(ivory, -0.1, 0.455, 0, 2.7, 0.136, 1.325)
      .box(rubber, -0.1, 0.253, 0, 2.81, 0.239, 0.841)
      .box(gold, -0.1, 0.466, 0, 2.772, 0.049, 1.36)
      .box(0xfff1db, -0.1, 1.313, 0, 2.686, 0.023, 1.352);
    windows(body, [-0.956, -0.164, 0.628], 0.964, 0.763, 0.693, true);
    s.mount(body, x, 0, 0);
  }
  s.box(rubber, -1.624, 0.938, 0, 0.379, 1.252, 1.209)
    .mount(
      new Shapes().coach(
        [
          [-0.128, 0, 0.592, 0.617, 0x382f47],
          [-0.057, 0, 0.636, 0.63, 0x645272],
          [0.028, 0, 0.636, 0.63, 0x4a3a59],
          [0.141, 0, 0.595, 0.577, 0x272237],
        ],
        12,
        0.457
      ),
      -1.64,
      0.946,
      0
    )
    .shell(
      [
        [0.181, 0.917, 2.445, 0.494, 0.312, stone, 0.944],
        [0.31, 0.894, 2.65, 0.635, 0.362, ivory, 1.388],
        [0.45, 0.871, 2.693, 0.676, 0.365, ivory, 1.443],
        [0.486, 0.866, 2.69, 0.678, 0.365, gold, 1.45],
        [0.56, 0.853, 2.676, 0.688, 0.369, gold, 1.431],
        [0.574, 0.864, 2.65, 0.68, 0.368, ivory, 1.409],
        [0.631, 0.862, 2.608, 0.672, 0.362, ivory, 1.423],
      ],
      6
    );
  windshield(
    s,
    [
      [0.589, 2.635, 1.615, 0.689],
      [0.659, 2.619, 1.606, 0.691],
      [0.774, 2.567, 1.55, 0.68],
      [0.908, 2.483, 1.471, 0.677],
      [1.056, 2.343, 1.331, 0.66],
      [1.208, 2.163, 1.15, 0.634],
      [1.352, 1.956, 0.944, 0.603],
      [1.491, 1.701, 0.689, 0.482],
      [1.557, 1.478, 0.465, 0.356],
      [1.608, 1.218, 0.247, 0.223],
      [1.62, 1.068, 0.196, 0.176],
    ],
    ivory,
    true
  );
  s.oval(ivory, 1.027, 1.548, 0, 0.206, 0.091, 0.3).oval(lamp, 2.657, 0.528, 0, 0.034, 0.043, 0.162, 8);
  for (const sign of [-1, 1]) {
    s.strip(
      [
        [
          [1.006, 0.476, sign * 0.681, gold],
          [1.982, 0.476, sign * 0.614, gold],
        ],
        [
          [1.006, 1.258, sign * 0.68, gold],
          [1.982, 0.51, sign * 0.613, gold],
        ],
      ].map((row) => (sign > 0 ? row : row.reverse()))
    );
  }
  return new Shapes().mount(s, 0, 1.287, 0);
}

function hovercraft() {
  const s = new Shapes().shell([
    [0.024, -1.651, 1.616, 0.912, 0.427, rubber],
    [0.085, -1.767, 1.688, 1.014, 0.521, 0x211e2d],
    [0.229, -1.85, 1.734, 1.117, 0.548, 0x3f3a55],
    [0.361, -1.839, 1.729, 1.121, 0.55, 0x544962],
    [0.476, -1.778, 1.691, 1.063, 0.538, rubber],
    [0.535, -1.693, 1.62, 0.968, 0.488, 0x292638],
    [0.546, -1.673, 1.61, 0.941, 0.475, mint],
    [0.658, -1.665, 1.593, 0.929, 0.466, mint],
    [0.677, -1.632, 1.55, 0.901, 0.447, 0x98e4d3],
    [0.68, -1.214, 1.209, 0.06, 0.045, mint],
  ]);
  for (const sign of [-1, 1])
    for (const z of [-0.41, 0, 0.41])
      s.mount(
        new Shapes().strip(
          [
            [0.119, 1.805],
            [0.223, 1.868],
            [0.359, 1.851],
            [0.462, 1.816],
            [0.54, 1.701],
          ].map(([y, x]) => [
            [-x, y, -0.019, 0x211d2f],
            [-x, y, 0.019, 0x211d2f],
          ])
        ),
        0,
        0,
        z,
        sign === 1 ? 0 : Math.PI
      );
  for (let i = -3; i <= 3; i++)
    for (const sign of [-1, 1])
      s.mount(
        new Shapes().strip(
          [
            [0.098, 1.049],
            [0.225, 1.136],
            [0.358, 1.139],
            [0.47, 1.088],
            [0.537, 0.988],
          ].map(([y, z]) => [
            [-0.018, y, z, 0x1b1626],
            [0.018, y, z, 0x1b1626],
          ])
        ),
        i * 0.346,
        0,
        0,
        sign === 1 ? 0 : Math.PI
      );
  const cabin = new Shapes().shell([
    [0.679, -0.575, 1.526, 0.808, 0.333, ivory, 0.551],
    [0.758, -0.547, 1.486, 0.791, 0.303, ivory, 0.54],
    [0.798, -0.53, 1.441, 0.768, 0.271, mint, 0.556],
    [0.839, -0.51, 1.06, 0.75, 0.238, 0x36586a, 0.216],
    [1.247, -0.412, 0.883, 0.639, 0.173, 0x2a435c, 0.15],
    [1.309, -0.387, 1.094, 0.625, 0.167, mint, 0.375],
    [1.344, -0.392, 1.033, 0.625, 0.156, ivory, 0.236],
    [1.452, -0.352, 0.965, 0.584, 0.131, ivory, 0.215],
    [1.483, -0.296, 0.905, 0.065, 0.052, ivory],
  ]);
  windshield(
    cabin,
    [
      [0.785, 1.493, 0.656, 0.773],
      [0.853, 1.49, 0.665, 0.763],
      [0.914, 1.443, 0.61, 0.729],
      [1.033, 1.357, 0.487, 0.664],
      [1.165, 1.264, 0.451, 0.601],
      [1.249, 1.203, 0.418, 0.585],
      [1.312, 1.151, 0.39, 0.57],
    ],
    mint
  );
  for (const side of [-1, 1]) {
    for (const x of [-0.294, 0.032, 0.367, 0.702])
      cabin.box(mint, x, 1.03, 0.698 * side, 0.064, 0.549, 0.04, -0.09, side * -0.21);
    cabin.box(mint, 1.184, 1.068, 0.526 * side, 0.082, 0.606, 0.066, 0.586, side * -0.197);
  }
  s.mount(cabin, 0, 0, 0, Math.PI)
    .box(ivory, -0.36, 1.496, 0, 0.775, 0.055, 0.683)
    .mount(
      new Shapes().coach(
        [
          [-0.252, 0, 0.063, 0.076, gold],
          [0.252, 0, 0.063, 0.076, gold],
        ],
        8
      ),
      -0.239,
      1.58,
      0,
      Math.PI / 2
    )
    .box(rubber, 0.133, 1.711, 0.245, 0.043, 0.68, 0.044)
    .box(0x665167, 0.133, 1.511, 0.245, 0.115, 0.066, 0.117)
    .box(0xa48d88, 0.129, 1.503, -0.326, 0.147, 0.057, 0.15)
    .box(0xa48d88, -0.641, 1.503, 0.342, 0.147, 0.057, 0.15)
    .oval(lamp, 0.13, 1.598, -0.327, 0.076, 0.091, 0.078, 8)
    .oval(lamp, -0.642, 1.598, 0.342, 0.071, 0.092, 0.076, 8);
  for (const side of [-1, 1]) {
    const fan = new Shapes().turn(
      [
        [-0.155, 0.415, rubber],
        [-0.147, 0.471, gold],
        [0.103, 0.496, gold],
        [0.149, 0.456, 0xffac5a],
        [0.142, 0.397, gold],
        [0.096, 0.386, rubber],
        [-0.158, 0.415, rubber],
      ],
      16
    );
    for (let i = 0; i < 4; i++)
      fan.mount(new Shapes().box(0x535064, 0, 0.077, 0, 0.826, 0.023, 0.119, 0.286), 0, 0, 0, (i * Math.PI) / 4);
    fan.oval(rubber, 0, 0, 0, 0.131, 0.161, 0.132, 9);
    s.mount(fan, 1.119, 1.201, 0.504 * side, 0, 0, 1.498);
  }
  return s;
}
function hangar() {
  const s = new Shapes();
  // Continuous corrugated arch with an inset, warm-lit lining and rolled end caps.
  const rows: number[][] = [
    [-2.31, 1.389, 0x97899b],
    [-2.29, 1.43, 0xb7a8bb],
  ];
  for (let i = 0; i < 5; i++) {
    const x = -2.28 + i * 0.451;
    rows.push(
      [x, 1.41, 0x877a96],
      [x + 0.023, 1.442, 0xc7b6cf],
      [x + 0.409, 1.442, 0xb4a7bf],
      [x + 0.442, 1.408, 0x847590]
    );
  }
  rows.push(
    [-0.003, 1.452, 0xdfc9cb],
    [0.026, 1.416, 0xc4a4bf],
    [0.027, 1.216, 0xb293a1],
    [0, 1.183, 0x7f5264],
    [-0.119, 1.184, 0x956462],
    [-0.147, 1.184, 0xbe8863],
    [-0.186, 1.184, 0xb78159],
    [-0.217, 1.184, 0x875d5b],
    [-1.468, 1.184, 0x534055],
    [-2.31, 1.184, 0x372d48]
  );
  s.strip(
    rows.map(([x, r, c]) => {
      const row = [[x, 0.008, -r, c]];
      for (let i = 0; i <= 14; i++) {
        const a = (Math.PI * i) / 14;
        row.push([x, 1.124 + Math.sin(a) * r * 0.934, -r * Math.cos(a), c]);
      }
      row.push([x, 0.008, r, c]);
      return row;
    })
  );
  for (const z of [-1, 1]) s.box(0xffc261, 0.043, 0.484, 1.324 * z, 0.042, 0.398, 0.093);
  return s
    .mount(outcrop(), -0.835, 0, -1.736, 2.23)
    .box(0x635068, -0.94, 0.013, 0, 2.64, 0.02, 2.487)
    .box(0x56394b, -0.243, 2.204, 0, 0.161, 0.132, 1.079)
    .box(lamp, -0.122, 2.107, 0, 0.099, 0.092, 0.977)
    .box(0x9e8c93, -1.643, 0.473, 1.886, 1.43, 0.926, 0.814)
    .box(0xb6a5ad, -1.646, 0.949, 1.89, 1.481, 0.065, 0.847)
    .box(0x786771, -1.44, 0.491, 1.89, 0.065, 0.983, 0.871)
    .box(0x786771, -2.206, 0.491, 1.89, 0.065, 0.983, 0.871);
}

function shelter(train: boolean) {
  const s = new Shapes(),
    roof = train ? ivory : mint;
  const a = train ? 1.695 : 1.271;
  s.coach(
    [
      [-a, 1.239, 0, 0, roof],
      [-a, 1.252, 0.128, 0.471, roof],
      [-a + 0.041, 1.261, 0.14, 0.49, roof],
      [a - 0.041, 1.261, 0.14, 0.49, roof],
      [a, 1.252, 0.128, 0.471, roof],
      [a, 1.239, 0, 0, roof],
    ],
    16,
    0.568
  )
    .box(train ? gold : 0x478d8c, 0, 1.239, 0.49, a * 2 - 0.076, 0.064, 0.029)
    .box(0xe6c0b0, 0, 0.321, 0, 2 * a - 0.388, 0.176, 0.418)
    .box(0xdda6a3, 0, 0.46, 0.17, 2 * a - 0.388, 0.21, 0.09)
    .box(0xd8bfbd, 0, 0.041, 0, 2 * a + 0.467, 0.063, 1.153);
  for (const side of [-1, 1]) s.box(0xf6d7bd, 0, 0.078, side * 0.469, 2 * a + 0.388, 0.021, 0.148);
  for (let x = -a; x < a; x += 0.48) s.box(0xa88b92, x, 0.074, 0, 0.012, 0.003, 1.14);
  s.box(train ? gold : 0x45847c, 0, 1.227, -0.488, a * 2 - 0.069, 0.06, 0.031);
  for (const sign of [-1, 1]) s.box(train ? 0xfff0db : 0xa6d4c5, 0, 1.355, 0.433 * sign, a * 2 - 0.092, 0.016, 0.025);
  if (!train)
    for (const x of [-0.511, 0, 0.511]) {
      s.oval(0x534457, x, 0.724, 0, 0.172, 0.181, 0.163, 7).oval(0x3f354e, x, 0.474, 0, 0.153, 0.164, 0.133, 7);
    }
  for (const side of [-1, 1]) {
    for (const dz of [-0.269, 0.269]) s.box(rubber, side * (a - 0.207), 0.622, dz, 0.06, 1.211, 0.066);
    s.box(0xa893a4, side * (a - 0.417), 0.146, 0, 0.146, 0.247, 0.339);
  }
  return s;
}
function rail() {
  const s = new Shapes().box(0x52455f, -1.49, 1.242, 0, 8.86, 0.12, 0.632);
  for (const sign of [-1, 1])
    s.box(0xc3a9a6, -1.49, 1.299, 0.263 * sign, 8.86, 0.247, 0.22).box(
      0xebe0d9,
      -1.49,
      1.416,
      0.263 * sign,
      8.86,
      0.035,
      0.168
    );
  for (const u of [-4.37, 1.477])
    s.box(0xc2a9b2, u, 0.124, 0, 0.851, 0.248, 0.889)
      .box(0xb099ab, u, 0.675, 0, 0.574, 0.866, 0.611)
      .box(0x887281, u, 1.126, 0, 0.823, 0.137, 0.874);
  return s;
}

function jetty() {
  const s = new Shapes()
    .box(0xe0c1bb, 0.459, 0.187, -1.927, 2.926, 0.174, 0.876)
    .box(0xe7cabc, 0.459, 0.274, -1.927, 2.582, 0.021, 0.623);
  for (const x of [-0.98, 1.887])
    for (const z of [-1.522, -2.326])
      s.mount(
        new Shapes().turn(
          [
            [0, 0.089, 0x312d49],
            [0.346, 0.085, 0x68586a],
            [0.35, 0.107, 0x413d53],
            [0.398, 0.103, stone],
            [0.4, 0, trim],
          ],
          8
        ),
        x,
        0,
        z
      );
  for (let j = 0; j < 7; j++) s.box(0xa58488, -0.62 + j * 0.366, 0.286, -1.929, 0.015, 0.003, 0.862);
  return s;
}

// Bake a small periodic caustic tile once, then drift it in the existing canal
// shader. Two nearest cells define the network of bright edges on the water.
function waterTile() {
  const size = 96,
    data = new Uint8Array(size * size * 4);
  const jitter = (i: number) => 0.417 * Math.sin(i * 93.79);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (i * 7) / size,
        y = (j * 7) / size;
      let first = 10,
        second = 10;
      for (let u = Math.floor(x) - 1; u <= Math.floor(x) + 1; u++)
        for (let v = Math.floor(y) - 1; v <= Math.floor(y) + 1; v++) {
          const seed = ((u + 7) % 7) + 7 * ((v + 7) % 7);
          const d = (u + 0.5 + jitter(seed) - x) ** 2 + (v + 0.5 + jitter(seed + 62) - y) ** 2;
          if (d < first) {
            second = first;
            first = d;
          } else if (d < second) second = d;
        }
      const shine = Math.exp(-25 * (second - first)) * (0.081 + 0.714 * first);
      data.set(
        [9 + shine * 156, 49 + first * 31 + shine * 143, 91 + first * 41 + shine * 123, 255],
        4 * (i + j * size)
      );
    }
  const texture = new DataTexture(data, size, size);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function radarBase() {
  return dish()
    .mount(outcrop(), 0.186, 0, 1.856, 0.69)
    .mount(
      new Shapes().turn(
        [
          [-0.008, 0.528, 0x7d5364],
          [0.32, 0.39, 0xaf7686],
          [0.421, 0, 0xb7808e],
        ],
        7
      ),
      -0.962,
      0,
      1.102
    )
    .mount(
      new Shapes().turn(
        [
          [-0.01, 0.239, 0x714861],
          [0.175, 0.174, 0x936175],
          [0.217, 0, 0xb7808e],
        ],
        6
      ),
      1.069,
      0,
      1.82
    );
}

// Authoring entry points for the offline Blender occlusion bake.
export const airfieldModels = {
  dish: radarBase,
  receiver,
  stairs,
  bus: rocketBus,
  pod,
  train: express,
  hover: hovercraft,
  shelter: () => shelter(false),
  platform: () => shelter(true),
  hangar,
  jetty,
  rail,
};

const fleet = [
  ['City bus', rocketBus, -0.72],
  ['Rescue ambulance', pod, 0],
  ['Local locomotive and coach', express, 0],
  ['Passenger ferry', hovercraft, 0.2],
] as const;

/** Follow the host's live service transforms. The trip clock, decals, routes and taps stay with each stop. */
export class Airfield {
  private readonly cleanup: (() => void)[] = [];
  private readonly restore: Object3D[] = [];
  private readonly follow: (() => void)[] = [];
  private readonly radar;
  private readonly restoreFloor: () => void;

  constructor(scene: EventClassScene, pools: LightPools, isLocked: (slot: number) => boolean) {
    const root = scene.root.parent!;
    // Tint the existing plaza in world space, including the cutout around the radar stairs.
    const rim = verge(scene, pools);
    const { gate, approachAxis: axis } = scene;
    this.follow.push(() => rim.position.set(gate.offsetX, 0, gate.offsetZ));
    const floor = root.getObjectByName('Plaza floor');
    this.restoreFloor = () => {};
    if (floor instanceof Mesh && floor.material instanceof MeshBasicNodeMaterial) {
      const surface = floor.material;
      const previous = surface.colorNode;
      const origin = TSL.vec2(gate.offsetX, gate.offsetZ);
      const local = TSL.positionWorld.xz.sub(origin);
      const distance = local.dot(TSL.vec2(axis.x, axis.z));
      const dusk = TSL.mix(TSL.color(0xf8bd9e), TSL.color(0x8874af), TSL.smoothstep(-7, 6, distance));
      const edge = local.dot(TSL.vec2(axis.z, -axis.x)).abs().smoothstep(4.6, 9.8);
      const warmth = distance.mul(1.44).sin().mul(0.015);
      surface.colorNode = TSL.mix(dusk, TSL.color(0x675e95), TSL.smoothstep(1, 42, distance)).mul(
        edge.mul(-0.23).add(1).add(warmth)
      );
      surface.needsUpdate = true;
      this.restoreFloor = () => {
        surface.colorNode = previous;
        surface.needsUpdate = true;
      };
    }
    const masonry = root.getObjectByName('Subway masonry')!;
    const subway = masonry.parent!;
    this.hide(scene, masonry);
    this.attach(stairs().part(scene, true, 'stairs'), subway, new Matrix4());
    const footing = radarBase().part(scene, true, 'dish');
    this.attach(footing, subway, new Matrix4().makeTranslation(2.243, 0, 0.396));
    this.radar = receiver().part(scene, true, 'receiver');
    this.attach(this.radar, footing, new Matrix4().makeRotationY(-1.42));
    pools.add(footing, 0, 0.029, 0, 2.257, 0x23152e, 0.995, 2.163);
    for (const a of [0, -0.524, -1.57])
      pools.add(footing, 1.085 * Math.sin(a), 0.625, 1.085 * Math.cos(a), 0.668, 0xff953f, 0.794);
    // The radar rotates independently from its masonry footing.
    pools.add(this.radar, 0.653, 3.07, -0.65, 0.647, 0xff4628, 0.96);
    const lamps = (station: Object3D, points: number[][]) => {
      const markers = new Shapes();
      for (const [x, z] of points) {
        markers.mount(
          new Shapes().turn(
            [
              [0, 0.151, rubber],
              [0.054, 0.151, 0x765264],
              [0.092, 0.114, glass],
              [0.39, 0.112, 0x493745],
              [0.417, 0.129, 0xff9e46],
              [0.479, 0.124, 0xffec9b],
              [0.565, 0.084, 0xfffad3],
              [0.588, 0, 0xffffee],
            ],
            8
          ),
          x,
          0,
          z
        );
        pools.add(station, x, 0.042, z, 0.97, 0xff9959, 0.66, 1.01);
        pools.add(station, x, 0.557, z, 0.52, 0xff8931, 0.62);
      }
      this.attach(markers.part(scene), station, new Matrix4());
    };
    lamps(subway, [
      [-1.312, -1.328],
      [1.39, -1.314],
      [-1.377, 1.287],
    ]);
    for (const [i, [name, build, parked]] of fleet.entries()) {
      const service = root.getObjectByName(name)!;
      const stop = service.parent!;
      const body = build().part(scene, true, (['bus', 'pod', 'train', 'hover'] as const)[i]);
      this.hide(
        scene,
        root.getObjectByName(
          ['Bus stop sign and bench', 'Ambulance landing', 'Local train platform', 'Ferry landing'][i]
        )!
      );
      if (i === 3)
        for (const side of [-1, 1])
          pools.add(body, side > 0 ? -0.642 : 0.137, 1.612, 0.33 * side, 0.325, 0xff8a24, 0.588);
      for (const x of i === 2 ? [-3.7, -1.47, 0.39, 1.647] : [-1, 1])
        pools.add(body, x, 0.041, 0.124, 2.296, 0x36213f, i === 2 ? 0.49 : 0.84, i === 2 ? 2.327 : 1.938);
      const pad = new Shapes();
      for (let j = 0; j < 5; j++) {
        if (i === 0) pad.box(0xd7a066, -2.49 + j * 0.967, 0.022, 1.324, 0.52, 0.016, 0.153);
        if (i === 1) pad.box(0xd7a066, 2.324, 0.022, -1.66 + j * 0.81, 0.094, 0.012, 0.469);
      }
      if (i === 0 || i === 1) this.attach(pad.part(scene, false), stop, new Matrix4());
      if (i === 0 || i === 1)
        for (const side of [-1, 1])
          pools.add(body, i === 0 ? 2.23 : 1.29, i === 0 ? 0.606 : 0.412, side * (i === 0 ? 0.66 : 0.839), 0.604);
      if (i === 1) pools.add(body, -0.27, 1.866, 0, 0.568, 0xff4325, 0.76);
      if (i === 3) {
        const lagoon = stop.getObjectByName('Ferry canal');
        if (lagoon instanceof Mesh && lagoon.material instanceof MeshBasicNodeMaterial) {
          const old = lagoon.scale.clone(),
            material = lagoon.material;
          const previous = material.colorNode,
            x = lagoon.position.x,
            texture = waterTile();
          lagoon.scale.z = 2.513;
          lagoon.position.x -= 0.928;
          const uv = TSL.positionLocal.xz.mul(TSL.vec2(0.36, 0.896));
          const t = TSL.time.mul(0.046);
          const swell = uv.y.mul(12).add(t.mul(9)).sin().mul(0.021);
          material.colorNode = TSL.texture(texture, uv.add(TSL.vec2(swell, t)).fract()).rgb;
          material.needsUpdate = true;
          this.cleanup.push(() => {
            lagoon.scale.copy(old);
            lagoon.position.x = x;
            material.colorNode = previous;
            material.needsUpdate = true;
            texture.dispose();
          });
        }
        lamps(stop, [
          [-0.752, -1.947],
          [1.637, -1.947],
        ]);
        this.attach(jetty().part(scene, true, 'jetty'), stop, new Matrix4());
      }
      if (i === 2)
        lamps(stop, [
          [0.143, 2.278],
          [-3.86, 2.278],
        ]);
      // Keep the footprint decals and wake driven by the original service.
      for (const child of service.children) {
        if (!child.visible || !('paint' in child || child.children.length)) continue;
        this.hide(scene, child);
      }
      const wide = new Matrix4().makeScale(1, 1, 1.17);
      const dock = new Matrix4().makeTranslation(parked, 0, 0);
      body.matrixAutoUpdate = false;
      this.follow.push(() => {
        const locked = isLocked(i + 1);
        body.visible = locked || service.visible;
        if (!body.visible) return;
        const parent = locked ? stop : service;
        parent.updateWorldMatrix(true, false);
        body.matrix.copy(parent.matrixWorld);
        if (locked) body.matrix.multiply(dock);
        if (i === 3) body.matrix.multiply(wide);
        body.matrixWorldNeedsUpdate = true;
        body.paint.color.setHex(locked ? 0xf2e8f1 : 0xffffff);
      });
      if (i === 0 || i === 2) {
        const train = i === 2;
        const x = train ? -1.856 : -0.809,
          z = train ? 2.203 : 2.506;
        const bench = shelter(train).part(scene, true, train ? 'platform' : 'shelter');
        if (!train)
          lamps(stop, [
            [x + 1.568, z],
            [x - 1.571, z],
          ]);
        pools.add(bench, 0, 0.102, 0, 2.624, 0x322036, 0.68, 0.91);
        this.attach(bench, stop, new Matrix4().makeTranslation(x, 0, z));
        if (train) {
          this.attach(rail().part(scene, true, 'rail'), stop, new Matrix4());
          for (const x of [-4.37, 1.477]) pools.add(stop, x, 0.029, 0, 1.237, 0x251736, 0.92, 1.1);
          pools.add(body, 2.693, 1.816, 0, 0.42, 0xff9829, 0.72);
        }
      }
      if (i === 1) {
        lamps(stop, [
          [-0.601, 1.554],
          [-0.601, -1.554],
        ]);
        const arch = hangar().part(scene, true, 'hangar');
        pools.add(arch, 0.079, 1.949, 0, 1.031, 0xff9c37, 0.52);
        for (const side of [-1, 1]) pools.add(arch, 0.104, 0.453, side * 1.324, 0.567, 0xff8b3a, 0.7);
        pools.add(arch, -1.275, 0.041, 0, 3.45, 0x231832, 0.96, 2.823);
        this.attach(arch, stop, new Matrix4().makeTranslation(-0.659, 0.017, 0));
      }
    }
  }

  private hide(scene: EventClassScene, part: Object3D) {
    scene.replaceSolids?.(part);
    if (part.visible) {
      this.restore.push(part);
      part.visible = false;
    }
  }

  private attach(part: ReturnType<EventClassScene['clay']>, parent: Object3D, offset: Matrix4) {
    part.matrixAutoUpdate = false;
    this.follow.push(() => {
      parent.updateWorldMatrix(true, false);
      part.matrix.multiplyMatrices(parent.matrixWorld, offset);
      part.matrixWorldNeedsUpdate = true;
    });
  }

  update(age: number) {
    for (const pose of this.follow) pose();
    this.radar.matrix.multiply(this.turn.makeRotationY(0.145 * Math.sin(age * 0.82)));
  }
  private readonly turn = new Matrix4();

  dispose() {
    this.restoreFloor();
    for (const reset of this.cleanup) reset();
    for (const part of this.restore) part.visible = true;
  }
}
