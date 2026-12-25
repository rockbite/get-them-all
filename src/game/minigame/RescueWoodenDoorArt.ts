import { Color, Group } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import type { ClayPart } from '../batch/ClayBatch';
import type { SceneSettings } from '../settings';
import type { RescueWoodenDoor } from './RescueWoodenDoor';

export type RescueWoodenDoorPose = Pick<RescueWoodenDoor, 'age' | 'damage' | 'broken' | 'brokenAge'>;

const woods = [0xb9783e, 0xa96a33, 0xc48549, 0xa4642f, 0xb7753b];
const planks = woods.length;
/** Seconds before the debris has shrunk into the floor. */
const debrisLife = 1.5;
interface Piece { part: ClayPart; x: number; y: number; z: number; plank: number; upper: boolean; brace: boolean }

/** Nailed planks that crack one after another, then burst towards the room. Everything joins the shared clay batch. */
export class RescueWoodenDoorArt {
  readonly root = new Group();
  private readonly pieces: Piece[] = [];
  private readonly cracks: { part: ClayPart; at: number }[] = [];
  private readonly geometries: { dispose(): void }[] = [];

  constructor(art: SceneArt, settings: SceneSettings, readonly width: number) {
    const height = settings.wallHeight * 1.2, step = width / planks, split = height * .52;
    const paint = art.clay.paint(settings.roughness), dark = art.clay.paint(1);
    dark.color.copy(new Color(0x3d2110));
    const bake = (draw: (shapes: ClayShapes) => void, target = paint) => {
      const shapes = new ClayShapes(); draw(shapes);
      const geometry = shapes.bake(); this.geometries.push(geometry);
      const part = art.clay.part(geometry, target); this.root.add(part);
      return part;
    };
    for (let i = 0; i < planks; i++) for (const upper of [false, true]) {
      const h = upper ? height - split + (i % 2) * .07 : split;
      const x = (i - (planks - 1) / 2) * step, y = upper ? split + h / 2 : h / 2;
      this.pieces.push({ x, y, z: 0, plank: i, upper, brace: false,
        part: bake(shapes => shapes.box(woods[i], 0, 0, 0, step * .94, h, .17, .03)) });
    }
    for (const upper of [false, true]) {
      this.pieces.push({ x: 0, y: height * (upper ? .78 : .26), z: .13, plank: planks / 2, upper, brace: true,
        part: bake(shapes => {
          shapes.box(0x87501f, 0, 0, 0, width * .97, .19, .1, .03);
          for (let i = 0; i < planks; i++) shapes.oval(0x55555c, (i - (planks - 1) / 2) * step, 0, .055, .075, .075, .05);
        }) });
    }
    // Jagged splits open in a fixed order, so the same countdown always looks the same.
    [[1, .62, .22], [3, .38, .4], [2, .55, .58], [0, .42, .72], [4, .6, .84]].forEach(([plank, level, at]) => {
      const crack = bake(shapes => {
        let y = -.2;
        for (let i = 0; i < 4; i++, y += .13) shapes.box(0xffffff, (i % 2 ? .045 : -.045), y, 0, .05, .17, .02, .005, i % 2 ? .55 : -.55);
      }, dark);
      crack.position.set((plank - (planks - 1) / 2) * step, height * level, .1);
      this.cracks.push({ part: crack, at });
    });
  }

  pose(door: RescueWoodenDoorPose) {
    const { damage, broken, brokenAge } = door;
    for (const { part, at } of this.cracks) {
      const open = Math.max(0, Math.min(1, (damage - at) / .04));
      part.visible = !broken && open > 0; part.scale.setScalar(Math.max(.001, open));
    }
    // Two knocks a second, harder as the planks weaken.
    const beat = door.age * 2 % 1, knock = door.age && !broken ? Math.exp(-beat * 9) * (.35 + .65 * damage) : 0;
    this.root.position.y = 0;
    for (const { part, x, y, z, plank, upper, brace } of this.pieces) {
      if (!broken) {
        part.visible = true; part.scale.setScalar(1);
        const loose = upper && !brace ? Math.max(0, damage - .45 - (plank * 2 % planks) * .08) : 0;
        part.position.set(x, y, z + knock * (brace ? .05 : .05 + .025 * (plank % 2)));
        part.rotation.set(knock * .06 + loose * .3, 0, (plank % 2 ? 1 : -1) * loose * .28);
        continue;
      }
      part.visible = brokenAge < debrisLife;
      if (!part.visible) continue;
      const spin = plank * 2.4 + (upper ? 1.1 : 0) + (brace ? 3 : 0);
      const flight = Math.min(brokenAge, .42), rise = upper ? 2.3 : 1.2;
      const landed = Math.max(.1, y + rise * brokenAge - 9 * brokenAge * brokenAge);
      part.position.set(x + Math.sin(spin) * 1.5 * flight, landed, z + (1.2 + .9 * Math.abs(Math.cos(spin))) * flight);
      const fall = Math.min(1, brokenAge / .42);
      part.rotation.set(Math.PI / 2 * fall, Math.sin(spin * 1.7) * 1.1 * fall, Math.cos(spin) * .6 * fall);
      const fade = Math.max(0, Math.min(1, (brokenAge - .85) / (debrisLife - .85)));
      part.scale.setScalar(Math.max(.001, 1 - fade * fade));
    }
  }

  destroy() { for (const geometry of this.geometries) geometry.dispose(); this.root.clear(); }
}
