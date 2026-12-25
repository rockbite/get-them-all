import { Color, Group, RingGeometry } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import { radialDecal } from '../batch/DecalBatch';
import { BarrierRun } from '../gate/BarrierGeometry';
import { ContactShadowGeometry } from '../gate/ContactShadow';
import type { SceneSettings } from '../settings';
import type { RescueLayout, RescuePuzzle } from './RescuePuzzle';
import { rescueGroups } from './RescueGroups';
import type { RescueExit } from './RescueRoutes';

/** A walk-through rescue arch and a marked gathering area, all in the scene's existing batches. */
export class RescueFinishArt {
  readonly root = new Group();
  private readonly geometries: { dispose(): void }[] = [];
  private readonly boundary;
  private readonly halo;
  private readonly signal;
  private readonly idle: Color;
  private readonly bright: Color;

  constructor(art: SceneArt, settings: SceneSettings, layout: Pick<RescueLayout, 'safeRadius'>, private readonly exit: RescueExit) {
    const radius = layout.safeRadius, own = exit.group && rescueGroups[exit.group];
    const base = own ?? 0x508bd0, light = (share: number) => new Color(base).lerp(new Color(0xffffff), share);
    this.idle = new Color(base);
    this.bright = own === undefined ? new Color(0xc1e4ff) : light(.65);
    this.root.position.set(exit.center[0], 0, exit.center[1]);
    const archZ = -radius - .05, ivory = new Color(settings.wallColor).getHex();
    const shapes = new ClayShapes();
    for (const side of [-1, 1]) {
      shapes.box(ivory, side * 1.12, .12, archZ, .6, .24, .62, .06);
      shapes.box(ivory, side * 1.12, .92, archZ, .3, 1.7, .34, .065);
      shapes.box(base, side * 1.12, 1.24, archZ + .18, .19, .64, .035, .025);
    }
    shapes.box(ivory, 0, 1.92, archZ, 2.77, .65, .43, .09);
    shapes.box(base, 0, 1.92, archZ + .235, 2.4, .44, .055, .065);
    // People silhouettes identify the rescue destination without matching the green zombies.
    for (const x of [-.42, 0, .42]) {
      shapes.oval(0xffffff, x, 2.045, archZ + .28, .15, .15, .04);
      shapes.box(0xffffff, x, 1.88, archZ + .28, .19, .17, .035, .025);
      for (const side of [-1, 1]) shapes.box(0xffffff, x + side * .055, 1.78, archZ + .28, .065, .14, .035, .015);
    }
    const geometry = shapes.bake();
    this.root.add(art.clay.part(geometry, art.clay.paint(settings.roughness)));
    this.geometries.push(geometry);

    const lamp = new ClayShapes();
    for (const side of [-1, 1]) lamp.oval(0xffffff, side * 1.12, 2.28, archZ, .23, .18, .23);
    const lamps = lamp.bake();
    this.signal = art.clay.paint(settings.roughness);
    this.signal.color.copy(this.idle);
    this.root.add(art.clay.part(lamps, this.signal)); this.geometries.push(lamps);

    const runs = [-1, 1].map(side => {
      const run = new BarrierRun(1);
      run.x = side * 1.12 - .2; run.z = archZ; run.length = .4; run.thickness = .45;
      return run;
    });
    const shade = new ContactShadowGeometry(runs);
    shade.reshape(4, .35);
    const shadow = art.shadows.part(shade);
    shadow.opacity = .28 * settings.shadowStrength; shadow.position.y = .012;
    this.root.add(shadow); this.geometries.push(shade);

    const padGeometry = radialDecal(radius, radius, [0.9, 1], () => 1);
    const pad = art.ground.part(padGeometry);
    pad.color.copy(own === undefined ? new Color(0x9acbed) : light(.45)); pad.opacity = own === undefined ? .2 : .42; pad.position.y = .02;
    this.root.add(pad); this.geometries.push(padGeometry);
    if (exit.group === 'vip') {
      const geometry = vipLetters(base), letters = art.clay.part(geometry, art.clay.paint(settings.roughness));
      letters.rotation.x = -Math.PI / 2; letters.position.y = .03;
      this.root.add(letters); this.geometries.push(geometry);
    }
    const ring = new RingGeometry(radius - .09, radius, 64).rotateX(-Math.PI / 2);
    ring.deleteAttribute('uv');
    this.boundary = art.ground.part(ring, 1);
    this.boundary.color.set(own ?? 0x528ec4); this.boundary.position.y = .025;
    this.root.add(this.boundary); this.geometries.push(ring);
    const haloGeometry = radialDecal(radius * 1.16, radius * 1.16, [.78, .87, 1], t => t < .78 ? 0 : Math.max(0, 1 - t) * 3);
    this.halo = art.ground.part(haloGeometry);
    this.halo.color.copy(own === undefined ? new Color(0x88c7ff) : light(.35)); this.halo.position.y = .023; this.halo.opacity = 0;
    this.root.add(this.halo); this.geometries.push(haloGeometry);
  }

  pose(puzzle: RescuePuzzle) {
    let pulse = 0;
    for (const person of puzzle.survivors) if (person.room === this.exit.room) pulse = Math.max(pulse, Math.sin(person.celebration * Math.PI));
    this.glow(pulse);
  }

  /** Light the lamps, ring and floor, from 0 to 1. */
  glow(pulse: number) {
    this.halo.opacity = pulse * .5;
    this.boundary.opacity = .8 + pulse * .2;
    this.signal.color.copy(this.idle).lerp(this.bright, pulse);
  }

  destroy() { for (const geometry of this.geometries) geometry.dispose(); this.root.clear(); }
}

/** Large letters on the floor: the steep shared camera hides most of the sign's face. */
function vipLetters(color: number) {
  const shapes = new ClayShapes(), bar = .2;
  for (const side of [-1, 1]) shapes.box(color, -.72 + side * .17, 0, 0, bar, .92, .05, .02, side * -.38);
  shapes.box(color, -.06, 0, 0, bar, .9, .05, .02);
  shapes.box(color, .38, 0, 0, bar, .9, .05, .02);
  for (const y of [.36, 0]) shapes.box(color, .62, y, 0, .4, .18, .05, .02);
  shapes.box(color, .8, .18, 0, bar, .52, .05, .02);
  return shapes.bake();
}
