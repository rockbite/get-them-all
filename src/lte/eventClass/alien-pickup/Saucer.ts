import type { LightPools } from './LightPools';
import { approachSeconds, beamRadius, flightOffset, liftSeconds, passSeconds } from './flight';
import { PassengerDisplay } from './PassengerDisplay';
import { Group, Float32BufferAttribute, SphereGeometry, type Raycaster } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { Shapes } from './Shapes';
import { pulseRing, tractorBeam } from './TractorBeam';

const ink = 0x373347,
  green = 0xcaff35;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));

export function spacecraft() {
  const s = new Shapes().turn(
    [
      [-0.355, 0, 0xfaffae],
      [-0.355, 0.57, 0xf6ff95],
      [-0.34, 0.65, 0xbcff0e],
      [-0.31, 0.68, 0x749024],
      [-0.305, 0.71, 0xc3d86e],
      [-0.255, 1.19, 0xc3accc],
      [-0.16, 1.71, 0xb69dab],
      [-0.1, 1.87, 0xb993b9],
      [0, 1.96, 0xe3bff7],
      [0.095, 1.975, 0xf3d6ff],
      [0.18, 1.95, 0xcbafff],
      [0.27, 1.84, 0xb69af3],
      [0.34, 1.65, 0x947bcb],
      [0.39, 1.31, 0x846abb],
      [0.4, 1.02, 0x59488c],
      [0.47, 0.98, 0xd2c4ff],
      [0.49, 0.93, 0xb697ff],
      [0.47, 0.88, 0x362864],
      [0.43, 0, 0x241b47],
    ],
    44
  );
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    s.mount(
      new Shapes().turn(
        [
          [-0.084, 0, 0xecff7a],
          [-0.08, 0.255, green],
          [-0.064, 0.32, 0xbaff10],
          [-0.041, 0.346, 0x88ac22],
          [0.025, 0.36, 0xb5de46],
        ],
        18
      ),
      1.27 * Math.sin(a),
      -0.245,
      1.27 * Math.cos(a),
      a,
      -0.14
    );
  }
  s.oval(0x80b733, 0, 0.73, 0, 0.257, 0.31, 0.23).oval(0x98ea3e, 0, 1.147, 0, 0.411, 0.403, 0.386, 24);
  for (const side of [-1, 1]) {
    s.mount(
      new Shapes()
        .oval(0x19142d, 0, 0, 0, 0.115, 0.158, 0.066, 16)
        .oval(0xffffff, -0.023, 0.044, 0.061, 0.028, 0.034, 0.012, 8),
      side * 0.174,
      1.109,
      0.332,
      side * 0.43,
      0,
      side * -0.32
    ).oval(0x92d73b, 0.318 * side, 0.78, 0.438, 0.093, 0.114, 0.096);
  }
  return s.oval(ink, 0, 0.964, 0.36, 0.037, 0.043, 0.019, 8);
}

// The hull follows the camera so the glass can carry baked Fresnel and two reflection
// strips in the shared effects buffer, with no separate material or environment pass.
function canopy() {
  const g = new SphereGeometry(1.015, 28, 9, 0, 2 * Math.PI, 0, Math.PI / 2);
  g.scale(1, 1.33, 1).translate(0, 0.431, 0);
  const n = g.getAttribute('normal'),
    rgba: number[] = [];
  for (let i = 0; i < n.count; i++) {
    const x = n.getX(i),
      y = n.getY(i),
      z = n.getZ(i);
    const rim = (1 - Math.abs(z * 0.94 - y * 0.28 + x * 0.18)) ** 3;
    const spec =
      Math.exp(-((x + 0.61) ** 2 * 45 + (y - 0.53) ** 2 * 110)) +
      Math.exp(-((x - 0.791) ** 2 * 140 + (y - 0.48) ** 2 * 74));
    rgba.push(
      0.09 + rim * 0.73 + spec,
      0.09 + rim * 0.78 + spec,
      0.41 + rim + spec,
      Math.min(1, 0.068 + rim * 0.71 + spec)
    );
  }
  g.setAttribute('color', new Float32BufferAttribute(rgba, 4));
  return g;
}

export function decoy() {
  const white = 0xfffaf1;
  const s = new Shapes()
    .oval(white, 0, 0, 0, 0.84, 0.6, 0.62, 20)
    .oval(ink, 0.24, 0.31, 0.08, 0.42, 0.33, 0.57)
    .oval(ink, -0.57, -0.03, 0, 0.32, 0.46, 0.49)
    .oval(white, -0.65, 0.14, 0.39, 0.56, 0.52, 0.5, 18)
    .oval(0xff93a9, -0.72, -0.03, 0.79, 0.51, 0.29, 0.27, 16);
  for (const side of [-1, 1]) {
    s.oval(ink, -0.66 + side * 0.5, 0.45, 0.38, 0.23, 0.12, 0.14)
      .oval(0xfd9eac, -0.66 + side * 0.54, 0.456, 0.471, 0.147, 0.067, 0.063)
      .oval(0xffcb75, -0.66 + side * 0.29, 0.61, 0.37, 0.09, 0.17, 0.09)
      .oval(ink, -0.69 + side * 0.225, 0.28, 0.812, 0.068, 0.084, 0.065)
      .oval(0xfefbfa, -0.71 + side * 0.225, 0.313, 0.864, 0.017, 0.02, 0.016)
      .oval(0x9d495e, -0.72 + side * 0.18, -0.01, 1.04, 0.061, 0.074, 0.032);
    for (const x of [-0.42, 0.44])
      s.oval(white, x, -0.47, side * 0.29, 0.15, 0.28, 0.15).oval(ink, x, -0.69, side * 0.29, 0.155, 0.128, 0.155);
  }
  return s;
}

// A maximum of three tumbling figures in the beam. Their poses use the same solid batch as the ship.
function rider(scene: EventClassScene) {
  const root = new Group();
  scene.root.add(root);
  root.add(
    new Shapes().oval(ink, 0, 0.21, 0, 0.188, 0.188, 0.188).oval(ink, 0, -0.04, 0, 0.12, 0.167, 0.089, 8).part(scene)
  );
  const limbs = [-1, 1].map((side) => {
    const arm = new Shapes().oval(ink, 0.109 * side, 0, 0, 0.135, 0.047, 0.049, 8).part(scene);
    const leg = new Shapes().oval(ink, 0, -0.091, 0, 0.054, 0.122, 0.057, 8).part(scene);
    arm.position.set(0.089 * side, 0.01, 0);
    leg.position.set(0.06 * side, -0.147, 0);
    root.add(arm, leg);
    return { side, arm, leg };
  });
  return {
    root,
    pose(t: number) {
      root.rotation.set(0.45 * Math.cos(t * 7), t * 3, 0.9 * Math.sin(t * 4));
      for (const { side, arm, leg } of limbs) {
        arm.rotation.z = side * 0.55 + 0.9 * Math.sin(t * 14);
        leg.rotation.x = side * 0.88 * Math.cos(t * 12);
      }
    },
  };
}

export class Saucer {
  private readonly display;
  private readonly ship;
  private readonly cow;
  private readonly beam = new Group();
  private readonly ring = new Group();
  private readonly pulse;
  private readonly cone;
  private readonly dust;
  private readonly riders;
  private readonly runningLights;

  constructor(private readonly scene: EventClassScene, pools: LightPools) {
    this.display = new PassengerDisplay(scene);
    this.ship = spacecraft().part(scene, true, 'saucer');
    this.ship.name = 'Pickup saucer';
    this.beam.name = 'Tractor beam';
    this.ring.name = 'Pickup warning';
    this.cone = pools.layer(this.beam, tractorBeam());
    this.pulse = pools.layer(this.ring, pulseRing());
    pools.layer(this.ship, canopy());
    this.dust = Array.from({ length: 32 }, (_, i) =>
      pools.add(this.beam, 0, 0, 0, 0.08, i % 3 === 0 ? 0xfffff1 : 0xe4ff44, 0.92)
    );
    for (const x of [-1, 1]) pools.add(this.ship, x * 0.75, 0.978, 0.51, 0.24, 0xdfdfff, 0.46);
    this.ship.scale.setScalar(1.17);
    pools.add(this.ship, 0, -0.42, 0.23, 1.12, 0xd7ff27, 0.57);
    this.runningLights = Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3;
      return pools.add(this.ship, 1.28 * Math.sin(a), -0.36, 1.28 * Math.cos(a), 0.69, 0xbdff19, 0.66);
    });
    this.cow = decoy().part(scene, true, 'decoy');
    scene.root.add(this.beam, this.ring);
    this.beam.matrixAutoUpdate = false;
    this.riders = Array.from({ length: 3 }, () => rider(scene));
  }

  hit(raycaster: Raycaster) {
    return this.ship.visible && raycaster.ray.distanceSqToPoint(this.ship.position) < 2.32 ** 2;
  }

  pose(s: Record<string, number>) {
    const { ship, cow, beam } = this;
    const { x, z, time, protectedLeft, escape } = s;
    const leaving = protectedLeft > 0;
    const locked = s.lock > 0;
    const age = passSeconds - s.lock;
    ship.visible = leaving ? escape < 3.93 : locked || s.depart > 0;
    cow.visible = leaving && escape < 3.93;
    beam.visible = leaving ? escape < 2.6 : locked && age >= approachSeconds;
    this.ring.visible = leaving ? beam.visible : locked;
    for (const r of this.riders) r.root.visible = false;
    this.display.update(ship, leaving ? s.rescued - s.returned : s.captured, time);
    if (!ship.visible) return;
    const offset = leaving ? s.recall * (1 - clamp(escape / .7)) + clamp((escape - 2.56) / 1.37)
      : flightOffset(s);
    // The saucer banks in across the view, levels out over the ring and accelerates away.
    const flight = offset * offset;
    const right = this.scene.camera.matrixWorld.elements;
    const sweep = Math.sign(offset) * flight * (14 + 1 / this.scene.camera.projectionMatrix.elements[0]);
    const height = 4.26 + 0.14 * Math.sin(time * 2.5);
    const wobble = leaving ? ease((escape - 0.92) / 0.24) * Math.sin(escape * 17) : 0;
    // Skew the beam away from the camera so that the ship never hides the lift.
    const { gate, approachAxis: axis } = this.scene;
    const side = (x - gate.offsetX) * axis.z - (z - gate.offsetZ) * axis.x;
    const dx = 2.69 - 0.48 * side,
      dz = -1.11;
    ship.position.set(x + dx + sweep * right[0], height + flight * 4.8, z + dz + sweep * right[2]);
    ship.quaternion.copy(this.scene.camera.quaternion);
    ship.rotateZ(-0.19 + .51 * offset + 0.068 * Math.sin(time * 2.4) + wobble * 0.36);
    ship.rotateX(-0.29 + 0.053 * Math.sin(time * 2));
    ship.rotateY(-0.26 + 0.22 * Math.sin(time * 1.6));
    for (let i = 0; i < this.runningLights.length; i++) {
      const lit = (0.5 + 0.5 * Math.cos(time * 10 - (i * Math.PI) / 3)) ** 3;
      this.runningLights[i].width = .46 + lit * .65;
    }
    const reverse = leaving && escape >= 1.02;
    const power = leaving
      ? (1 - ease((escape - 2.34) / .26)) * (1 - flight)
      : ease((age - approachSeconds) / .12) * ease(s.lock / .2);
    const radius = beamRadius * power;
    beam.matrix.set(radius, dx, 0, x, 0, height - .25, 0, .028, 0, dz, radius, z, 0, 0, 0, 1);
    beam.matrixWorldNeedsUpdate = true;
    this.cone.tint.setHex(reverse ? 0x59fcff : 0xffffff);
    this.cone.opacity = power * .965;
    this.ring.position.set(x, .05, z);
    if (locked && age < approachSeconds) {
      // Announce the pickup footprint before the tractor beam switches on.
      const aim = ease(age / approachSeconds);
      const size = beamRadius * (1.6 - .6 * aim);
      this.ring.scale.set(size, 1, size);
      this.pulse.tint.setHex(0xffc979);
      this.pulse.opacity = ease(age / .13);
      return;
    }
    if (!leaving && !beam.visible) return;
    const cycle = ((reverse ? escape - 1.02 : leaving ? escape : age - approachSeconds) * 1.91) % 1;
    const pulseRadius = radius * (reverse ? .42 + cycle * 1.39 : 1.32 - .92 * cycle);
    this.ring.scale.set(pulseRadius, 1, pulseRadius);
    this.pulse.tint.copy(this.cone.tint);
    this.pulse.opacity = power * Math.sin(cycle * Math.PI) * .87;
    for (let i = 0; i < this.dust.length; i++) {
      const speck = this.dust[i];
      const age = (i * .618 + time * (.31 + (i % 5) * .049)) % 1;
      const u = reverse ? 1 - age : age;
      const a = i * 2.4 + time * (i % 2 ? 1.4 : -1.03),
        r = (.31 + (i % 7) * .119) * (1 - u * .74);
      speck.center.set(r * Math.cos(a), u * .97, r * Math.sin(a));
      speck.width = power * (i % 4 === 0 ? .205 : .123) * Math.sin(age * Math.PI);
    }
    if (leaving) {
      const lift = ease((escape - 0.18) / 0.91);
      cow.scale.setScalar(1.34 * ease(escape / 0.41) * (1 + 0.11 * Math.sin(escape * 15)));
      // The balloon launches from the runway while the returning ship is still offscreen.
      cow.position.set(x + dx, height, z + dz);
      if (escape > 2.56) cow.position.copy(ship.position);
      cow.position.y -= height - 0.68 - lift * (height - 1.35);
      cow.position.x -= (dx - 0.47) * (1 - lift) + 0.48 * lift;
      cow.position.z -= dz * (1 - lift) - 1.03 * lift;
      cow.quaternion.copy(this.scene.camera.quaternion);
      cow.rotateZ(-0.1 + 2.27 * lift + wobble * 0.23);
      cow.rotateY(-0.45);
      cow.rotateX(0.23);
    }
    for (let i = 0; i < 3; i++) {
      const r = this.riders[i];
      const t = s.time - s['pickup' + i];
      if (leaving) {
        const wave = Math.min(4, Math.max(0, Math.floor((escape - 0.93 - i * 0.13) / 0.74)));
        const fall = (escape - 0.93 - i * 0.13) / 0.74 - wave;
        if (wave * 3 + i >= s.rescued || fall < 0 || fall >= 1 || escape > 2.46) continue;
        r.root.position.set(
          x + (dx + 1.08) * (1 - fall) + (i - 1) * 0.68 * fall,
          height - 0.44 - (height - 0.79) * fall * fall,
          z + dz * (1 - fall) + 0.52 * fall
        );
        r.root.scale.setScalar(ease(fall * 4));
        r.pose(fall + i);
      } else {
        if (t < 0 || t >= liftSeconds) continue;
        const u = t / liftSeconds,
          a = 6 * u + i * 2.09;
        r.root.position.set(
          x + dx * u + Math.sin(a) * 0.52 * (1 - u),
          0.34 + u * (height - 0.62),
          z + dz * u + Math.cos(a) * 0.52 * (1 - u)
        );
        r.root.scale.setScalar(1.28 * (1 - ease((u - 0.74) / 0.26)));
        r.pose(t + i);
      }
      r.root.visible = true;
    }
  }
}
