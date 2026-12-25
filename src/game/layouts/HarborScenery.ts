import {
  DoubleSide,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  TSL,
} from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import { gateAxis } from '../gate/GateContact';
import type { StationPlace } from '../stations/StationLayout';
import { HarborChannels } from './HarborChannels';
import { quayWall } from './QuayWall';
import type { HarborGround } from './HarborGround';

function scenery(kind: string) {
  const s = new ClayShapes();
  const cream = 0xffeed0,
    red = 0xd65340,
    slate = 0x39566b;
  if (kind === 'roof') {
    // A half-submerged attic, with only the gable, tiles and chimney above the tide.
    s.box(0xf0c486, 0, 0.17, 0, 1.62, 0.36, 1.18);
    for (const side of [-1, 1]) {
      s.box(0xa95740, side * 0.47, 0.47, 0, 1.16, 0.12, 1.57, 0.024, -side * 0.42);
      for (let z = -0.64; z < 0.75; z += 0.25)
        s.box(0xc47751, side * 0.47, 0.54, z, 1.15, 0.038, 0.035, 0.012, -side * 0.42);
    }
    s.box(cream, 0.43, 0.72, -0.29, 0.22, 0.66, 0.22);
    s.box(slate, 0.43, 1.06, -0.29, 0.27, 0.09, 0.27);
  } else if (kind === 'beacon') {
    s.cylinder(0x8b8274, 0, 0.13, 0, 0.85, 1.2, 0.27, 0, 8);
    s.cylinder(cream, 0, 0.62, 0, 0.45, 0.55, 0.82);
    s.cylinder(red, 0, 1.26, 0, 0.39, 0.45, 0.49);
    s.cylinder(cream, 0, 1.73, 0, 0.33, 0.39, 0.46);
    s.cylinder(slate, 0, 1.99, 0, 0.54, 0.45, 0.1);
    s.cylinder(0xffd46a, 0, 2.24, 0, 0.28, 0.29, 0.42, 0, 8);
    for (const x of [-0.22, 0.22]) for (const z of [-0.18, 0.18]) s.box(slate, x, 2.23, z, 0.05, 0.44, 0.05);
    s.cylinder(red, 0, 2.56, 0, 0.06, 0.48, 0.28, 0, 8);
  } else {
    s.cylinder(red, 0, 0.12, 0, 0.26, 0.35, 0.22);
    s.cylinder(cream, 0, 0.3, 0, 0.15, 0.26, 0.18);
    s.cylinder(red, 0, 0.5, 0, 0.047, 0.15, 0.22);
    s.oval(0xffcf5e, 0, 0.66, 0, 0.13, 0.14, 0.13);
  }
  return s.bake();
}

/** One continuous animated water surface for every berth. Its vertex bands follow the authored coastline. */
export class HarborScenery {
  readonly root = new Group();
  private readonly water;
  private readonly props;
  private readonly canalCovers = new Map<number, { index:number; y:number }[]>();
  private baked?: { indices: number[]; base: number[]; shift: number[] };
  private readonly wall;
  private readonly geometry = new BufferGeometry();
  private readonly rows;
  private tidal = false;
  private readonly covered = TSL.uniform(0);
  private openMask = 0;
  private readonly channels = new HarborChannels();
  private readonly outerBanks: Float32Array;
  constructor(
    private readonly ground: HarborGround,
    private readonly art: SceneArt,
    private readonly places: readonly StationPlace[]
  ) {
    const spec = ground.spec;
    this.root.rotation.y = Math.atan2(gateAxis.x, gateAxis.z);
    // Extra sections describe the curved outer edges of the individual low-water slips.
    const sections = spec.terraced
      ? spec.shore
      : spec.shore.flatMap((b, i) => {
          if (!i || b.depth < -3) return [b];
          const a = spec.shore[i - 1],
            n = Math.ceil((b.depth - a.depth) / 0.5);
          return Array.from({ length: n }, (_, j) => {
            const t = (j + 1) / n;
            return {
              depth: a.depth + (b.depth - a.depth) * t,
              left: a.left + (b.left - a.left) * t,
              right: a.right + (b.right - a.right) * t,
            };
          });
        });
    this.rows = [
      { ...spec.shore[0], depth: -512 },
      ...sections,
      ...(ground.closedEnd ? [{ ...spec.shore.at(-1)!, depth: spec.shore.at(-1)!.depth + 1.55 }] : []),
      { ...spec.shore.at(-1)!, depth: 512 },
    ];
    this.outerBanks = new Float32Array(this.rows.length * 2);
    const deep = new Color(spec.water),
      pale = deep.clone().lerp(new Color(0xc3f4ed), 0.52);
    const tones = [new Color(0xffedcb), new Color(0x79a6ab), pale, deep.clone().lerp(pale, 0.2), deep, deep];
    const colors: number[] = [],
      indices: number[] = [];
    const strip = (count: number, columns: number, tone: (col: number) => Color) => {
      const start = colors.length / 3;
      for (let row = 0; row < count; row++)
        for (let col = 0; col < columns; col++) {
          colors.push(...tone(col).toArray());
          const a = start + row * columns + col;
          if (row && col) indices.push(a - columns - 1, a - 1, a, a - columns - 1, a, a - columns);
        }
    };
    if (spec.terraced) {
      const shade = deep.clone().multiplyScalar(0.76);
      const shallow = deep.clone().lerp(new Color(0xb3dcd5), 0.21);
      const canal = [shallow, shallow, shade, shade, deep, deep];
      for (let i = 0; i < 2; i++) strip(this.rows.length, canal.length, (col) => canal[col]);
    } else
      for (let i = 0; i < 2; i++) strip(this.rows.length, 8, (col) => tones[[0, 1, 2, 3, 4, 5, 3, 2][col]]);
    this.geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    this.geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(colors.length), 3));
    this.geometry.setIndex(indices);
    // The ripples need world-space phase across every inlet. The shared clay and decal materials do not sample time.
    const material = new MeshBasicNodeMaterial({
      vertexColors: !spec.terraced,
      side: DoubleSide,
      polygonOffset: !spec.terraced,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const p = TSL.positionWorld,
      time = TSL.time;
    const swell = TSL.mx_noise_float(TSL.vec2(p.x.mul(0.66), p.z.mul(1.25).add(time.mul(0.11))));
    const crest = p.z.mul(8.8).add(p.x.mul(1.4)).add(swell.mul(6)).add(time.mul(0.95)).sin();
    const glint = crest.smoothstep(0.88, 0.985).mul(swell.smoothstep(0.04, 0.55));
    const canalWave = p.z.mul(1.42).add(p.x.mul(0.39)).add(swell.mul(1.8)).add(time.mul(0.49)).sin();
    material.colorNode = spec.terraced
      ? TSL.mix(TSL.attribute('color', 'vec3'), TSL.color(deep), this.covered)
          .mul(canalWave.mul(0.028).add(1))
          .add(glint.mul(0.015))
      : TSL.vec3(swell.mul(0.055).add(1)).add(glint.mul(0.25));
    material.outputNode = art.output;
    this.water = new Mesh(this.geometry, material);
    this.water.name = 'Harbor water';
    this.water.position.y = 0.001;
    this.root.add(this.water);
    this.wall = art.clay.part(new BufferGeometry(), art.clay.paint(0.95));
    this.wall.paint.color.setHex(spec.terraced ? 0xffffff : 0xf3e6d4);
    this.root.add(this.wall);
    this.props = spec.props.map((prop) => {
      const part = art.clay.part(scenery(prop.kind), art.clay.paint(0.9));
      part.position.set(prop.side, 0, prop.depth);
      part.rotation.y = (prop.yaw * Math.PI) / 180;
      this.root.add(part);
      return part;
    });
  }

  place(radius: number) {
    this.ground.radius = radius;
    if (this.baked) this.fitApron(radius);
    else if (!this.ground.spec.terraced) this.replaceWall(quayWall(this.ground, this.places));
    this.root.position.set(gateAxis.x * radius, 0, gateAxis.z * radius);
    this.updateChannels();
    if (this.ground.spec.terraced) {
      // Shade the shallows and the foot of the quay in the same permanent water surface.
      const pos = this.geometry.getAttribute('position');
      let i = 0;
      for (const edge of ['left', 'right'] as const) {
        const sign = edge === 'left' ? -1 : 1;
        for (const row of this.rows) {
          const bank = this.ground.bank(row, edge);
          const center = (row.left + row.right) * 0.5;
          const outside = this.ground.closedEnd && row.depth >= this.ground.frontAt(0);
          for (const x of [
            center,
            bank - sign * Math.min(0.5, Math.abs(bank - center)),
            bank,
            outside ? bank : bank + sign * 0.1,
            outside ? bank : bank + sign * 0.75,
            sign * 512,
          ])
            pos.setXYZ(i++, x, 0, row.depth);
        }
      }
      pos.needsUpdate = true;
    }
    this.updateWater();
    this.geometry.computeBoundingSphere();
  }

  setSurface(surface: BufferGeometry) {
    const pos = surface.getAttribute('position'),
      apron = surface.getAttribute('_apron');
    this.baked = { indices: [], base: [], shift: [] };
    if (apron)
      for (let i = 0; i < apron.count; i++) {
        const shift = apron.getX(i);
        if (Math.abs(shift) < 0.0001) continue;
        this.baked.indices.push(i);
        this.baked.base.push(pos.getX(i));
        this.baked.shift.push(shift);
      }
    this.canalCovers.clear();
    const masks=surface.getAttribute('_slips');
    if (masks) for (let i=0;i<masks.count;i++) {
      const mask=masks.getX(i);
      if (!mask) continue;
      const cover=this.canalCovers.get(mask) ?? [];
      if (!this.canalCovers.has(mask)) this.canalCovers.set(mask,cover);
      cover.push({index:i,y:pos.getY(i)});
    }
    this.replaceWall(surface);
    this.updateCovers();
    this.fitApron(this.ground.radius);
  }

  private replaceWall(geometry: BufferGeometry) {
    const old = this.wall.geometry;
    this.wall.geometry = geometry;
    if (old.getAttribute('position')?.count === geometry.getAttribute('position').count)
      this.wall.needsUpdate = true;
    else this.art.clay.build();
    old.dispose();
  }

  private fitApron(radius: number) {
    const { indices, base, shift } = this.baked!;
    const pos = this.wall.geometry.getAttribute('position'),
      growth = Math.max(0, radius - 3);
    for (let j = 0; j < indices.length; j++) pos.setX(indices[j], base[j] + growth * shift[j]);
    if (indices.length) this.wall.needsUpdate = true;
  }

  setTide(level: number) {
    const tide = Math.round(Math.min(1, Math.max(0, level)) * 512) / 512;
    if (this.tidal && this.ground.tide === tide) return false;
    this.tidal = true;
    this.ground.channels = this.channels;
    this.ground.tide = tide;
    this.covered.value = Math.min(1, tide * 1.6);
    this.updateWater();
    return true;
  }

  setOpenBerths(levels: readonly number[]) {
    let mask = 0;
    for (let i = 0; i < levels.length; i++) if (levels[i] > 0) mask |= 1 << i;
    if (mask === this.openMask) return;
    this.openMask = mask;
    this.updateCovers();
    this.updateChannels();
    if (this.tidal) this.updateWater();
  }

  private updateCovers() {
    if (!this.canalCovers.size) return;
    const positions=this.wall.geometry.getAttribute('position');
    const bed=this.ground.spec.terraced!.canalHeight-.4;
    for (const [mask,cover] of this.canalCovers)
      for (const {index,y} of cover) positions.setY(index,(mask & this.openMask) ? bed : y);
    this.wall.needsUpdate=true;
  }

  private updateChannels() {
    this.channels.rebuild(this.places, this.openMask, this.ground.radius);
    if (this.ground.spec.terraced) {
      this.ground.channels = this.channels;
      return;
    }
    let i = 0;
    for (const edge of ['left', 'right'] as const) {
      const sign = edge === 'left' ? -1 : 1;
      for (const row of this.rows)
        this.outerBanks[i++] = this.channels.outerBank(row.depth, sign, this.ground.bank(row, edge));
    }
  }

  private updateWater() {
    const pos = this.geometry.getAttribute('position');
    this.water.position.y = this.ground.waterY;
    // The city's stepped pavement intersects a horizontal water surface as it rises.
    if (this.ground.spec.terraced) return;
    let index = 0,
      section = 0;
    for (const edge of ['left', 'right'] as const) {
      const sign = edge === 'left' ? -1 : 1;
      for (const row of this.rows) {
        const bank = this.ground.edgeAt(row.depth, edge);
        const calm = this.outerBanks[section++];
        const outer = this.tidal ? Math.max(0, (calm - bank) * sign) + this.ground.tide * 110 : 512;
        const foam = Math.min(1, outer / 4);
        const pastTip = this.ground.closedEnd && row.depth > this.ground.spec.shore.at(-1)!.depth;
        for (const offset of [
          0,
          0.065 * foam,
          0.18 * foam,
          0.47 * foam,
          1.55 * foam,
          outer * 0.95,
          outer * 0.99,
          outer,
        ])
          pos.setXYZ(index++, bank + sign * (pastTip && offset < outer * 0.95 ? 0 : offset), 0, row.depth);
      }
    }
    pos.needsUpdate = true;
    this.water.position.y = 0.001 + this.ground.tide * 0.23;
  }

  dispose() {
    this.geometry.dispose();
    this.water.material.dispose();
    this.wall.geometry.dispose();
    for (const prop of this.props) prop.geometry.dispose();
  }
}
