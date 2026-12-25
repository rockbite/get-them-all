import { Shapes } from './Shapes';
import {
  alloy,
  beacon,
  brass,
  coast,
  coral,
  cream,
  emblem,
  glass,
  ink,
  light,
  pane,
  red,
  sun,
  teal,
  tread,
  wheel,
} from './StationKit';

// The back half of the stairwell is roofed. Steps follow the host's seven treads,
// so passengers appear under cover and climb all the way to the open apron.
export function shelterExit() {
  const s = new Shapes();
  for (let i = 0; i < 7; i++) {
    const y = -0.2 * (i + 1),
      z = -1.28 + ((i + 0.5) * 2.4) / 7;
    s.box(
      [0xcdc7b7, 0x9caeb0, 0x79888c, 0x586776, 0x3a5468, 0x293649, 0x212a3b][i],
      0,
      y - 0.11,
      z,
      2.34,
      0.22,
      0.346
    ).box(ink, 0, y + 0.004, z + 0.14, 2.314, 0.009, 0.049);
  }
  s.box(0xd5c8b1, 0, -0.105, -1.278, 2.4, 0.211, 0.13)
    .box(ink, 0, -0.27, 1.26, 2.64, 2.73, 0.28)
    .box(coast, 0, 0.494, 1.405, 2.5, 0.948, 0.17);
  for (const side of [-1, 1]) {
    const x = 1.251 * side;
    s.box(0x87929b, x, -0.59, 0, 0.235, 1.79, 2.61)
      .box(cream, x, 0.291, 0, 0.285, 0.124, 2.659)
      .box(coast, x, 0.69, 1.086, 0.287, 0.89, 0.922)
      .box(teal, x, 0.63, 0.635, 0.323, 0.869, 0.192)
      .box(cream, x, 0.824, 0.533, 0.183, 0.233, 0.061)
      .box(ink, x, 0.602, 1.127, 0.337, 0.553, 0.664)
      .box(coast, x, 0.446, -0.413, 0.068, 0.22, 1.459)
      .box(sun, x, 0.594, -0.419, 0.083, 0.089, 1.548)
      .box(ink, x, 0.371, -1.213, 0.302, 0.322, 0.297)
      .box(sun, x, 0.526, -1.213, 0.312, 0.117, 0.312)
      .box(light, x, 0.606, -1.213, 0.248, 0.068, 0.248);
    for (const z of [-1.124, 0.31]) s.box(brass, x, 0.485, z, 0.087, 0.24, 0.087);
    for (let i = 0; i < 3; i++) s.box(alloy, x, 0.438 + i * 0.156, 1.122, 0.38, 0.07, 0.58);
    for (const z of [-0.973, -0.636, -0.299]) {
      s.box(cream, side * 0.997, -0.293 - (z + 0.85) * 0.57, z, 0.057, 0.099, 0.212, 0, 0.53);
    }
    s.mount(beacon(), side * 1.076, 1.38, 1.057);
  }
  const roof = new Shapes().shell(
    [
      [1.046, -1.35, 1.35, 0.553, 0.126, ink],
      [1.118, -1.459, 1.459, 0.661, 0.171, coast],
      [1.201, -1.49, 1.49, 0.691, 0.196, teal],
      [1.223, -1.495, 1.495, 0.696, 0.196, cream],
      [1.306, -1.495, 1.495, 0.696, 0.196, cream],
      [1.327, -1.473, 1.473, 0.684, 0.179, coral],
      [1.432, -1.416, 1.416, 0.639, 0.225, coral],
      [1.5, -1.316, 1.316, 0.567, 0.241, coral],
      [1.514, -1.29, 1.29, 0.527, 0.215, coral],
      [1.515, -1.1, 1.1, 0, 0, coral],
    ],
    3
  );
  s.mount(roof, 0, -0.119, 1.114)
    .mount(emblem(0.974), 0, 1.412, 1.114, 0, -Math.PI / 2)
    .box(ink, 0, 0.644, 1.519, 1.89, 0.421, 0.091);
  // The shelter's shutter tape and illuminated chevrons point out toward the wheel.
  for (let i = -3; i <= 3; i++) s.box(sun, i * 0.257, 0.642, 1.572, 0.115, 0.35, 0.013, -0.41);
  for (const z of [-1.49, -1.758])
    for (const side of [-1, 1])
      s.mount(new Shapes().box(cream, 0, 0, 0, 0.548, 0.012, 0.103), side * 0.215, 0.019, z, side * -0.513);
  return s;
}

export function busStop() {
  const s = new Shapes();
  // A painted timber bench and striped canopy between the exits.
  const canopy = new Shapes()
    .box(teal, 0, 0.191, 0, 1.406, 0.38, 0.525)
    .box(0xf29b47, 0, 0.41, 0, 1.508, 0.092, 0.499)
    .box(0xf29b47, 0, 0.653, 0.205, 1.507, 0.37, 0.063, 0, 0.062);
  for (const x of [-0.68, 0.68]) canopy.box(ink, x, 0.747, 0.177, 0.07, 1.48, 0.071);
  for (let i = -3; i <= 3; i++) {
    const c = i % 2 ? teal : cream;
    canopy
      .box(c, i * 0.252, 1.476, -0.022, 0.252, 0.138, 0.813, 0, -0.092)
      .box(c, i * 0.252, 1.352, -0.416, 0.252, 0.185, 0.066);
  }
  return s
    .mount(canopy, -0.603, -0.109, 2.058)
    .box(ink, 1.549, 0.794, 1.64, 0.092, 1.59, 0.092)
    .box(sun, 1.549, 1.52, 1.64, 0.521, 0.548, 0.122)
    .box(ink, 1.549, 1.54, 1.709, 0.325, 0.271, 0.023)
    .box(cream, 1.549, 1.602, 1.724, 0.24, 0.089, 0.013);
}

export function evacuationBus() {
  const s = new Shapes().shell(
    [
      [0.186, -2, 2, 0.56, 0.206, tread],
      [0.231, -2.114, 2.156, 0.67, 0.239, red],
      [0.34, -2.139, 2.173, 0.702, 0.25, coral],
      [0.61, -2.147, 2.185, 0.714, 0.256, coral],
      [0.658, -2.147, 2.185, 0.714, 0.256, cream],
      [0.704, -2.147, 2.185, 0.714, 0.256, cream],
      [0.725, -2.147, 2.185, 0.715, 0.256, sun],
      [0.857, -2.147, 2.185, 0.715, 0.256, sun],
      [0.883, -2.133, 2.183, 0.705, 0.263, ink],
      [0.92, -2.133, 2.177, 0.705, 0.268, glass],
      [1.398, -2.102, 2.084, 0.705, 0.306, 0x347184],
      [1.47, -2.09, 2.06, 0.696, 0.306, glass],
      [1.496, -2.095, 2.072, 0.709, 0.306, sun],
      [1.579, -2.067, 2.044, 0.718, 0.31, sun],
      [1.61, -2.038, 2.014, 0.706, 0.315, cream],
      [1.717, -1.92, 1.894, 0.577, 0.311, cream],
      [1.734, -1.841, 1.808, 0.466, 0.31, cream],
      [1.745, -1.521, 1.506, 0, 0, cream],
    ],
    4
  );
  const tire = wheel(0.291, 0.091, brass);
  for (const side of [-1, 1]) {
    for (const x of [-1.835, 0.726]) s.mount(tire, x, 0.287, side * 0.694, 0, (side * Math.PI) / 2);
    for (const x of [-1.2, 1.38]) {
      s.box(ink, x, 0.87, side * 0.717, 0.942, 1.256, 0.052)
        .box(0x182232, x, 0.742, side * 0.746, 0.863, 0.954, 0.015)
        .box(alloy, x, 0.213, side * 0.722, 0.908, 0.063, 0.191);
    }
    for (const x of [-0.698, -0.212, 0.288, 0.866, 1.867]) s.box(sun, x, 1.183, side * 0.69, 0.062, 0.654, 0.052);
    for (const x of [-0.424, 0.076, 0.576]) s.mount(pane(0.47, 0.566), x, 1.174, side * 0.716, side > 0 ? 0 : Math.PI);
    for (const x of [-0.38, 0.09, 0.56]) s.box(cream, x, 0.478, side * 0.715, 0.174, 0.24, 0.014, -0.49);
    s.box(coral, 2.012, 1.11, 0.747 * side, 0.167, 0.286, 0.125)
      .box(ink, 2.054, 1.105, 0.625 * side, 0.07, 0.064, 0.285)
      .oval(light, 2.166, 0.613, 0.42 * side, 0.051, 0.118, 0.102)
      .oval(red, -2.137, 0.615, 0.451 * side, 0.044, 0.102, 0.073)
      .box(coral, -0.303, 1.849, 0.38 * side, 2.216, 0.069, 0.071);
  }
  // Broad curved windscreen and polished bumpers.
  s.box(ink, 2.19, 0.48, 0, 0.079, 0.194, 0.543)
    .box(cream, 2.203, 0.28, 0, 0.143, 0.118, 1.031)
    .box(cream, 2.139, 1.185, 0, 0.041, 0.641, 0.034, 0.199)
    .box(ink, -0.317, 1.764, 0, 2.228, 0.079, 0.826);
  for (const [x, w, h, c] of [
    [-1, 0.68, 0.351, coast],
    [-0.272, 0.657, 0.414, sun],
    [0.419, 0.586, 0.309, teal],
  ]) {
    s.mount(
      new Shapes().shell(
        [
          [0, -w / 2, w / 2, 0.34, 0.083, c],
          [h - 0.072, -w / 2, w / 2, 0.34, 0.083, c],
          [h, -w / 2 + 0.038, w / 2 - 0.038, 0.309, 0.082, c],
          [h, -w / 2 + 0.129, w / 2 - 0.129, 0, 0, c],
        ],
        2
      ),
      x,
      1.804,
      0
    )
      .box(ink, x, 1.806 + h, 0, 0.078, 0.019, 0.63)
      .box(cream, x, 1.823 + h, 0, 0.113, 0.018, 0.108);
  }
  s.box(alloy, 1.352, 1.748, 0, 0.576, 0.036, 0.785);
  for (let i = -2; i <= 2; i++) s.box(ink, 1.333 + i * 0.086, 1.771, 0, 0.041, 0.019, 0.648);
  return s;
}

// Both pairs of sliding doors share a motor. The host hinge supplies the trip phase.
export function busDoors(sign: number) {
  const s = new Shapes();
  for (const side of [-1, 1])
    for (const x of [-1.2, 1.38]) {
      const mid = x + sign * 0.216;
      s.box(sun, mid, 0.899, side * 0.765, 0.407, 1.149, 0.029)
        .box(coral, mid, 0.467, side * 0.783, 0.407, 0.276, 0.009)
        .mount(pane(0.354, 0.667), mid, 1.108, side * 0.79, side > 0 ? 0 : Math.PI);
    }
  return s;
}

export function rescueBase() {
  const s = new Shapes();
  s.box(0xd3bc9e, 2.096, 0.065, 0, 1.078, 0.13, 1.407).box(cream, 2.526, 0.135, 0, 0.096, 0.024, 1.351);
  // Most of the passengers come out of the field tent behind the truck.
  const canvas = new Shapes().coach(
    [
      [-0.766, 0.443, 0.089, 0.081, coast],
      [-0.757, 0.414, 0.813, 0.74, teal],
      [-0.684, 0.417, 0.885, 0.76, teal],
      [-0.614, 0.417, 0.907, 0.789, cream],
      [0.43, 0.417, 0.907, 0.789, cream],
      [0.45, 0.417, 0.913, 0.801, coral],
      [0.588, 0.417, 0.913, 0.801, coral],
      [0.625, 0.417, 0.898, 0.788, cream],
      [0.682, 0.417, 0.872, 0.763, cream],
      [0.686, 0.417, 0.788, 0.683, coast],
      [0.646, 0.417, 0.733, 0.633, ink],
      [0.642, 0.417, 0, 0, ink],
    ],
    16,
    0.52
  );
  s.mount(canvas, 1.519, -0.143, -2.046).mount(emblem(0.65, coral), 1.428, 1.199, -2.046, 0, -Math.PI / 2);
  for (const side of [-1, 1]) {
    s.box(coast, 1.529, 0.124, -2.046 + side * 0.784, 1.489, 0.214, 0.105);
    s.box(ink, 2.419, 0.152, side * 0.835, 0.273, 0.301, 0.271)
      .mount(beacon(), 2.419, 0.301, side * 0.834)
      .box(coast, 2.21, 0.479, -2.046 + side * 0.601, 0.037, 1.235, 0.163);
    for (let i = 0; i < 2; i++) {
      s.box(teal, 2.236, 0.451 + i * 0.171, -2.046 + side * 0.601, 0.041, 0.092, 0.163);
    }
  }
  return s;
}

function rescueRack() {
  const rack = new Shapes();
  for (const z of [-0.567, 0.567]) {
    rack.box(ink, 0.715, 0.032, z, 1.577, 0.079, 0.074);
    for (const x of [0.043, 1.402]) rack.box(ink, x, -0.064, z, 0.082, 0.223, 0.082);
  }
  for (const x of [0.043, 0.514, 0.958, 1.402]) rack.box(ink, x, 0.001, 0, 0.077, 0.066, 1.208);
  // The orange rescue sled has a raised nose and twin tie-downs.
  const sled = new Shapes().shell(
    [
      [0.006, -0.041, 1.428, 0.239, 0.166, red],
      [0.061, -0.075, 1.465, 0.292, 0.199, coral],
      [0.204, -0.106, 1.496, 0.316, 0.206, coral],
      [0.221, -0.058, 1.441, 0.244, 0.178, sun],
      [0.118, 0.04, 1.322, 0.196, 0.122, brass],
      [0.108, 0.261, 1.199, 0, 0, brass],
    ],
    3
  );
  rack.mount(sled, 0, 0.046, 0.264);
  for (const x of [0.353, 1.108])
    rack
      .box(tread, x, 0.283, 0.267, 0.089, 0.045, 0.689)
      .box(tread, x, 0.143, -0.061, 0.089, 0.28, 0.033)
      .box(tread, x, 0.143, 0.588, 0.089, 0.28, 0.033);
  // Three turns of climbing rope across the exposed half of the rack.
  const coil = new Shapes().turn(
    [
      [0, 0.115, brass],
      [0.021, 0.21, brass],
      [0.063, 0.222, sun],
      [0.095, 0.204, sun],
      [0.095, 0.127, 0xffce51],
      [0, 0.105, brass],
    ],
    12
  );
  for (let j = 0; j < 3; j++) rack.mount(coil, 0.858, 0.043 + j * 0.079, -0.317);
  return rack
    .box(teal, 0.217, 0.173, -0.308, 0.436, 0.269, 0.403)
    .mount(emblem(0.31), 0.217, 0.325, -0.308, 0, -Math.PI / 2);
}

export function mountainTruck() {
  // High-clearance mountain chassis, short nose, independent rear locker.
  const s = new Shapes().shell(
    [
      [0.461, -1.938, -0.099, 0.689, 0.114, tread],
      [0.649, -2.021, -0.041, 0.741, 0.106, brass],
      [1.103, -2.021, -0.041, 0.761, 0.139, sun],
      [1.181, -1.937, -0.041, 0.752, 0.139, sun],
      [1.213, -1.391, -0.041, 0.734, 0.139, sun],
      [1.232, -1.376, -0.041, 0.734, 0.139, ink],
      [1.667, -1.145, -0.081, 0.706, 0.167, 0x286885],
      [1.739, -1.137, -0.081, 0.706, 0.174, ink],
      [1.786, -1.2, -0.044, 0.742, 0.189, brass],
      [1.879, -1.154, -0.054, 0.733, 0.179, sun],
      [1.917, -1.048, -0.122, 0.618, 0.151, sun],
      [1.918, -0.932, -0.241, 0, 0, sun],
    ],
    3
  );
  s.box(ink, -2.026, 0.858, 0, 0.101, 0.384, 0.891)
    .box(tread, -2.059, 0.536, 0, 0.184, 0.199, 1.67)
    .box(alloy, -2.166, 0.548, 0, 0.114, 0.167, 0.537)
    .box(ink, -0.858, 1.962, 0, 0.272, 0.096, 1.29)
    .box(ink, -0.318, 0.413, 0, 3.609, 0.223, 1.323)
    .box(ink, 0.706, 1.069, 0, 1.493, 1.258, 1.312)
    .box(tread, 1.486, 0.271, 0, 0.221, 0.122, 1.321);
  for (let i = 0; i < 3; i++) s.box(alloy, -2.084, 0.735 + i * 0.117, 0, 0.025, 0.036, 0.799);
  const tire = wheel(0.473, 0.169, brass, true);
  for (const side of [-1, 1]) {
    const sign = (side * Math.PI) / 2;
    s.oval(light, -2.026, 0.873, side * 0.582, 0.082, 0.122, 0.127)
      .box(sun, -0.222, 1.475, side * 0.706, 0.083, 0.538, 0.063)
      .box(ink, -1.127, 1.312, side * 0.83, 0.156, 0.293, 0.197)
      .box(teal, 0.712, 1.092, side * 0.673, 1.437, 1.229, 0.121)
      .box(cream, 0.712, 1.107, side * 0.747, 1.437, 0.118, 0.039)
      .box(ink, 1.439, 1.09, side * 0.653, 0.172, 1.356, 0.207)
      .box(coral, 1.526, 1.537, side * 0.626, 0.043, 0.123, 0.124)
      .box(brass, 1.524, 0.673, side * 0.626, 0.046, 0.134, 0.121)
      .box(ink, -0.398, 0.512, side * 0.791, 0.76, 0.131, 0.285)
      .mount(emblem(0.421), 0.681, 1.446, side * 0.752)
      .box(alloy, -0.196, 1.269, side * 0.784, 0.124, 1.126, 0.129);
    for (const x of [-1.388, 0.656]) {
      s.mount(tire, x, 0.478, side * 0.845, 0, sign).box(ink, x, 1.002, side * 0.832, 0.771, 0.106, 0.389);
      for (const end of [-1, 1]) s.box(ink, x + end * 0.462, 0.876, side * 0.832, 0.357, 0.103, 0.376, -end * 0.981);
    }
    for (const k of [0.216, 0.496])
      s.mount(
        new Shapes().turn(
          [
            [-0.119, 0.114, ink],
            [0.067, 0.122, ink],
            [0.086, 0.112, alloy],
            [0.105, 0.087, light],
            [0.106, 0, light],
          ],
          8
        ),
        -0.855,
        2.042,
        k * side,
        0,
        0,
        Math.PI / 2
      );
  }
  return s.box(coast, 0.731, 1.741, 0, 1.543, 0.116, 1.465).mount(rescueRack(), 0, 1.903, 0);
}

export function rearShutter() {
  const s = new Shapes().box(ink, 0, -0.644, 0, 0.052, 1.288, 1.142);
  for (let i = 0; i < 8; i++) s.box(coast, 0.032, -0.072 - 0.148 * i, 0, 0.022, 0.126, 1.129);
  return s.box(sun, 0.054, -1.241, 0, 0.033, 0.095, 1.137).mount(emblem(0.649), 0.064, -0.604, 0, Math.PI / 2);
}
