import { Color, Group, RingGeometry } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import { radialDecal } from '../batch/DecalBatch';
import { BarrierRun } from '../gate/BarrierGeometry';
import { ContactShadowGeometry } from '../gate/ContactShadow';
import type { SceneSettings } from '../settings';
import type { RescueLayout, RescuePuzzle } from './RescuePuzzle';

/** A walk-through rescue arch and a marked gathering area, all in the scene's existing batches. */
export class RescueFinishArt {
  readonly root = new Group();
  private readonly geometries: { dispose(): void }[] = [];
  private readonly boundary;
  private readonly halo;
  private readonly signal;
  private readonly idleBlue = new Color(0x508bd0);
  private readonly brightBlue = new Color(0xc1e4ff);

  constructor(art: SceneArt, settings: SceneSettings, layout: Pick<RescueLayout, 'safeRadius' | 'exit'>) {
    const radius = layout.safeRadius;
    this.root.position.set(layout.exit[0], 0, layout.exit[1]);
    const archZ = -radius - .05, ivory = new Color(settings.wallColor).getHex();
    const shapes = new ClayShapes();
    for (const side of [-1, 1]) {
      shapes.box(ivory, side * 1.12, .12, archZ, .6, .24, .62, .06);
      shapes.box(ivory, side * 1.12, .92, archZ, .3, 1.7, .34, .065);
      shapes.box(0x508bd0, side * 1.12, 1.24, archZ + .18, .19, .64, .035, .025);
    }
    shapes.box(ivory, 0, 1.92, archZ, 2.77, .65, .43, .09);
    shapes.box(0x508bd0, 0, 1.92, archZ + .235, 2.4, .44, .055, .065);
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
    this.signal.color.copy(this.idleBlue);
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
    pad.color.set(0x9acbed); pad.opacity = .2; pad.position.y = .02;
    this.root.add(pad); this.geometries.push(padGeometry);
    const ring = new RingGeometry(radius - .09, radius, 64).rotateX(-Math.PI / 2);
    ring.deleteAttribute('uv');
    this.boundary = art.ground.part(ring, 1);
    this.boundary.color.set(0x528ec4); this.boundary.position.y = .025;
    this.root.add(this.boundary); this.geometries.push(ring);
    const haloGeometry = radialDecal(radius * 1.16, radius * 1.16, [.78, .87, 1], t => t < .78 ? 0 : Math.max(0, 1 - t) * 3);
    this.halo = art.ground.part(haloGeometry);
    this.halo.color.set(0x88c7ff); this.halo.position.y = .023; this.halo.opacity = 0;
    this.root.add(this.halo); this.geometries.push(haloGeometry);
  }

  pose(puzzle: RescuePuzzle) {
    let pulse = 0;
    for (const person of puzzle.survivors) pulse = Math.max(pulse, Math.sin(person.celebration * Math.PI));
    this.glow(pulse);
  }

  /** 1 is the peak of a rescue. */
  glow(pulse: number) {
    this.halo.opacity = pulse * .5;
    this.boundary.opacity = .8 + pulse * .2;
    this.signal.color.copy(this.idleBlue).lerp(this.brightBlue, pulse);
  }

  destroy() { for (const geometry of this.geometries) geometry.dispose(); this.root.clear(); }
}
