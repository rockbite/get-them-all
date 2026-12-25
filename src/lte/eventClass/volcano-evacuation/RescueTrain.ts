import { Shapes } from './Shapes';
import { alloy, beacon, coast, coral, cream, emblem, glass, ink, light, pane, red, sun, tread } from './StationKit';

// Railcar and platform face the exit lane. The host train's two door
// centres mirror into this model at x=.70 and x=-.38.
export function railPlatform() {
  const track = new Shapes().shell(
    [
      [-0.12, -2.92, 23.6, 0.9, 0.26, 0x785450],
      [0.015, -2.88, 23.6, 0.83, 0.23, 0x86635e],
      [0.016, 0, 0, 0, 0, 0x916c63],
    ],
    2
  );
  for (let i = 0; i < 43; i++) track.box(0x593f39, -2.6 + i * 0.615, 0.038, 0, 0.22, 0.055, 1.45);
  for (const side of [-1, 1]) {
    track
      .box(ink, 10.3, 0.062, side * 0.477, 25.96, 0.084, 0.127)
      .box(alloy, 10.3, 0.109, side * 0.477, 25.96, 0.026, 0.107)
      .box(ink, -2.48, 0.296, 0.477 * side, 0.15, 0.528, 0.131);
  }
  track.box(red, -2.48, 0.53, 0, 0.215, 0.221, 1.38);
  for (const z of [-0.54, 0, 0.54]) track.box(cream, -2.48, 0.542, z, 0.227, 0.222, 0.235);
  const platform = new Shapes().shell(
    [
      [-0.02, -1.38, 2.43, 0.497, 0.1, 0x815746],
      [0.19, -1.38, 2.43, 0.497, 0.1, 0xac806d],
      [0.21, -1.4, 2.45, 0.512, 0.11, cream],
      [0.253, -1.36, 2.41, 0.48, 0.095, cream],
      [0.253, 0, 0, 0, 0, cream],
    ],
    2
  );
  platform.box(sun, 0.51, 0.259, 0.38, 3.68, 0.015, 0.114);
  for (const x of [-1.16, 2.2]) {
    platform
      .box(coast, x, 0.847, -0.245, 0.11, 1.232, 0.112)
      .box(ink, x, 1.445, -0.21, 0.285, 0.217, 0.273)
      .oval(light, x, 1.468, -0.074, 0.08, 0.079, 0.034, 8);
  }
  return track.mount(platform, -0.34, 0, -1.2);
}

function underframe(s: Shapes, center: number) {
  s.box(tread, center, 0.406, 0, 3.22, 0.266, 1.08);
  const bogie = new Shapes().turn(
    [
      [-0.08, 0.188, tread],
      [0.04, 0.188, tread],
      [0.067, 0.149, ink],
      [0.068, 0.09, alloy],
      [0.08, 0, alloy],
    ],
    9
  );
  for (const side of [-1, 1])
    for (const x of [-1.34, -0.88, 0.88, 1.34]) s.mount(bogie, center + x, 0.306, side * 0.51, 0, (Math.PI / 2) * side);
}

function roofBox(s: Shapes, x: number) {
  s.box(ink, x, 1.88, 0, 0.955, 0.106, 0.757).box(alloy, x, 1.948, 0, 0.901, 0.099, 0.706);
  for (let i = -2; i <= 2; i++) s.box(ink, x + 0.135 * i, 2, 0, 0.067, 0.012, 0.52);
}

// Streamlined rescue railcar with a wraparound windshield and a matching coach.
export function rescueTrain() {
  const car = new Shapes().shell(
    [
      [0.284, -2.02, 1.78, 0.572, 0.12, ink, 0.39],
      [0.397, -2.188, 1.83, 0.671, 0.15, red, 0.48],
      [0.542, -2.24, 1.85, 0.711, 0.15, coral, 0.512],
      [0.827, -2.128, 1.85, 0.721, 0.15, coral, 0.46],
      [0.876, -2.091, 1.85, 0.724, 0.15, cream, 0.42],
      [0.974, -2.05, 1.85, 0.724, 0.15, cream, 0.421],
      [1.01, -2.023, 1.85, 0.723, 0.15, ink, 0.401],
      [1.54, -1.656, 1.85, 0.69, 0.16, glass, 0.281],
      [1.607, -1.603, 1.85, 0.683, 0.16, ink, 0.27],
      [1.663, -1.588, 1.85, 0.691, 0.16, cream, 0.26],
      [1.805, -1.471, 1.804, 0.616, 0.17, cream, 0.26],
      [1.865, -1.371, 1.736, 0.487, 0.17, cream],
      [1.87, 0, 0, 0, 0, cream],
    ],
    4
  );
  underframe(car, -0.047);
  roofBox(car, 1.123);
  car
    .mount(emblem(0.807, red), -0.576, 1.89, 0, 0, -Math.PI / 2)
    .mount(beacon(), 0.243, 1.87, 0)
    .box(ink, -1.842, 1.304, 0, 0.07, 0.776, 0.082, -0.605)
    .box(tread, 1.987, 1.025, 0, 0.36, 1.132, 1.04);
  const trailer = new Shapes().shell(
    [
      [0.385, -1.79, 1.79, 0.615, 0.146, red],
      [0.522, -1.822, 1.822, 0.709, 0.145, coral],
      [0.81, -1.822, 1.822, 0.72, 0.145, coral],
      [0.861, -1.822, 1.822, 0.72, 0.145, cream],
      [1.609, -1.822, 1.822, 0.705, 0.149, cream],
      [1.692, -1.815, 1.815, 0.691, 0.152, cream],
      [1.814, -1.753, 1.753, 0.587, 0.158, cream],
      [1.865, -1.693, 1.693, 0.451, 0.172, cream],
      [1.868, 0, 0, 0, 0, cream],
    ],
    3
  );
  underframe(trailer, 0);
  roofBox(trailer, 0);
  const window = pane(0.526, 0.579);
  for (const side of [-1, 1]) {
    const yaw = side === 1 ? 0 : Math.PI;
    car
      .mount(new Shapes().oval(ink, 0, 0, 0, 0.068, 0.143, 0.174, 9), -2.175, 0.656, 0.389 * side)
      .oval(light, -2.218, 0.664, 0.389 * side, 0.051, 0.092, 0.115, 9)
      .box(cream, -0.876, 1.3, side * 0.708, 0.122, 0.693, 0.045)

      .mount(window, 1.477, 1.293, 0.722 * side, yaw);
    for (let i = -2; i <= 2; i++) trailer.mount(window, 0.635 * i, 1.283, 0.716 * side, yaw);
    trailer.box(red, 1.82, 0.932, side * 0.465, 0.056, 0.187, 0.176);
  }
  for (const x of [0.7, -0.38]) {
    car.box(ink, x, 0.964, -0.746, 0.711, 1.349, 0.024).box(sun, x, 0.289, -0.752, 0.713, 0.055, 0.205);
  }
  car
    .box(coral, -0.469, 1.3, 0.713, 0.695, 0.664, 0.052)
    .mount(emblem(0.452), -0.465, 1.306, 0.747)
    .box(cream, 0.52, 1.277, 0.718, 1.162, 0.793, 0.04)
    .mount(window, 0.231, 1.293, 0.746)
    .mount(window, 0.82, 1.293, 0.746);
  return car.mount(trailer, 3.951, 0, 0);
}

export function trainDoors() {
  return new Shapes()
    .box(coral, 0, 0.958, 0, 0.719, 1.347, 0.057)
    .mount(pane(0.425, 0.535), 0, 1.268, -0.034, Math.PI)
    .box(cream, 0, 0.847, -0.032, 0.72, 0.086, 0.017);
}
