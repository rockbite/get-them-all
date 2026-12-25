import { Shapes } from './Shapes';
import {
  alloy,
  beacon,
  brass,
  coast,
  coral,
  cream,
  glass,
  ink,
  pane,
  red,
  sun,
  teal,
  tread,
  wheel,
} from './StationKit';

const lineY = 2.76;
export const climb = 0.187;
const doorXs = [-4.34, -1.49];

export function cableTerminal() {
  const s = new Shapes()
    .box(coast, -2.818, 0.133, 1.136, 4.597, 0.266, 1.173)
    .box(cream, -2.818, 0.261, 1.136, 4.627, 0.058, 1.197)
    .box(sun, -2.818, 0.299, 0.741, 4.589, 0.018, 0.132);
  for (const x of doorXs) {
    s.box(teal, x, 0.303, 1.249, 0.684, 0.025, 0.136).box(teal, x, 0.307, 1.353, 0.115, 0.024, 0.287);
  }
  for (let i = 0; i < 13; i++) s.box(ink, -0.731 - i * 0.344, 0.31, 0.741, 0.162, 0.028, 0.143, -0.025);
  // The line runs up to the mountain and levels out above the landing.
  s.box(ink, -1.476, lineY, 0, 7.448, 0.061, 0.063).box(
    ink,
    -13.32,
    lineY + 8.12 * climb,
    0,
    16.24 * Math.hypot(1, climb),
    0.061,
    0.063,
    -Math.atan(climb)
  );
  const pylon = new Shapes()
    .shell(
      [
        [0.013, -0.87, 0.87, 0.655, 0.169, ink],
        [0.188, -0.85, 0.85, 0.64, 0.169, teal],
        [0.288, -0.77, 0.77, 0.564, 0.183, teal],
        [0.311, -0.77, 0.77, 0.567, 0.183, cream],
        [0.57, -0.702, 0.702, 0.542, 0.181, cream],
        [0.573, -0.63, 0.63, 0, 0, cream],
      ],
      2
    )
    .box(red, 0, 1.569, 0, 0.312, 2.276, 0.377)
    .box(coral, 0.047, 1.569, 0, 0.338, 2.276, 0.337)
    .box(ink, 0, 2.692, 0, 1.626, 0.273, 0.523)
    .box(sun, 0, 2.875, 0, 1.777, 0.118, 0.526)
    .mount(beacon(), 0, 2.931, 0);
  for (const side of [-1, 1]) {
    pylon
      .box(coral, 0.387 * side, 1.538, 0, 0.14, 2.063, 0.213, side * 0.228)
      .mount(wheel(0.225, 0.071, brass), side * 0.568, 2.684, 0.289, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) pylon.box(cream, 0, 1.813 + i * 0.184, 0.184 * side, 0.532, 0.053, 0.09);
  }
  return s.mount(pylon, 1.513, 0, 0);
}

// Both cabins stop at the exact deck height used by the boarding curve.
export function gondolas() {
  const s = new Shapes();
  for (const door of doorXs) {
    const cabin = new Shapes()
      .shell(
        [
          [0.254, -0.851, 0.851, 0.407, 0.251, ink],
          [0.282, -0.938, 0.938, 0.477, 0.264, tread],
          [0.36, -1.057, 1.057, 0.548, 0.286, coral],
          [0.557, -1.118, 1.118, 0.629, 0.298, coral],
          [0.682, -1.122, 1.122, 0.646, 0.306, red],
          [0.713, -1.122, 1.122, 0.648, 0.306, cream],
          [0.821, -1.122, 1.122, 0.651, 0.305, cream],
          [0.847, -1.122, 1.122, 0.653, 0.304, ink],
          [1.139, -1.146, 1.146, 0.669, 0.312, glass],
          [1.482, -1.102, 1.102, 0.653, 0.308, 0x32728a],
          [1.525, -1.097, 1.097, 0.641, 0.311, ink],
          [1.547, -1.146, 1.146, 0.668, 0.304, coral],
          [1.664, -1.104, 1.104, 0.637, 0.323, coral],
          [1.731, -1.011, 1.011, 0.549, 0.289, coral],
          [1.768, -0.917, 0.917, 0.417, 0.214, coral],
          [1.781, -0.636, 0.636, 0, 0, coral],
        ],
        3
      )
      .box(ink, -0.285, 0.961, 0.658, 0.788, 1.133, 0.064)
      .box(alloy, -0.285, 0.436, 0.663, 0.794, 0.074, 0.148)
      .mount(pane(0.648, 0.611), 0.511, 1.187, 0.67)
      .box(cream, 0.112, 1.172, 0.672, 0.061, 0.702, 0.033)
      .box(ink, 0, 1.78, 0, 0.881, 0.09, 0.499)
      .box(alloy, -0.117, 2.135, 0, 0.133, 0.762, 0.155, -0.326)
      .box(ink, 0.016, 2.59, 0, 0.15, 0.358, 0.15)
      .box(sun, 0, 2.677, 0, 0.726, 0.174, 0.15)
      .box(cream, -0.696, 1.166, 0.669, 0.048, 0.718, 0.039)
      .box(cream, 0.887, 1.166, 0.643, 0.052, 0.718, 0.046);
    for (const x of [-0.715, 0.715])
      for (let j = 0; j < 3; j++) cabin.box(red, x, 1.78, (j - 1) * 0.147, 0.27, 0.032, 0.051);
    for (const side of [-1, 1]) {
      cabin
        .box(cream, side * 0.34, 1.178, -0.646, 0.063, 0.716, 0.045)
        .box(cream, 1.122 * side, 1.175, -0.066, 0.083, 0.718, 0.066)
        .box(sun, 1.093 * side, 0.588, 0.196, 0.085, 0.119, 0.217)
        .mount(wheel(0.127, 0.064, brass), 0.234 * side, lineY + 0.024, 0, 0, Math.PI / 2);
    }
    s.mount(cabin, door + 0.285, 0, 0);
  }
  return s;
}

export function gondolaDoors() {
  const s = new Shapes();
  for (const x of doorXs) {
    s.box(coral, x, 0.973, 0.706, 0.724, 1.123, 0.044)
      .box(cream, x, 0.763, 0.734, 0.724, 0.099, 0.027)
      .mount(pane(0.628, 0.635), x, 1.175, 0.734);
  }
  return s;
}
