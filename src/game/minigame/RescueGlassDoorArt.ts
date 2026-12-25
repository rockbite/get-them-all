import { Group } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import type { ClayPart } from '../batch/ClayBatch';
import type { DecalPart } from '../batch/DecalBatch';
import type { SceneSettings } from '../settings';
import type { RescueGlassDoor } from './RescueGlassDoor';

const steel = 0x6f8c9b, postWidth = .13;
/** Panes stay this visible beside the posts when fully open. */
const folded = .14;

/** Two sliding panes in a slim steel frame, with a lamp that is red while people have to wait. */
export class RescueGlassDoorArt {
  readonly root = new Group();
  private readonly panes: { frame: ClayPart; glass: DecalPart; side: number }[] = [];
  private readonly wait: ClayPart;
  private readonly go: ClayPart;
  private readonly geometries: { dispose(): void }[] = [];
  private readonly reach: number;

  constructor(art: SceneArt, settings: SceneSettings, readonly width: number) {
    const height = settings.wallHeight * 1.25, paint = art.clay.paint(settings.roughness);
    const bake = (draw: (shapes: ClayShapes) => void) => {
      const shapes = new ClayShapes(); draw(shapes);
      const geometry = shapes.bake(); this.geometries.push(geometry);
      return geometry;
    };
    const solid = (draw: (shapes: ClayShapes) => void) => {
      const part = art.clay.part(bake(draw), paint); this.root.add(part);
      return part;
    };
    this.reach = width / 2 - postWidth;
    solid(shapes => {
      for (const side of [-1, 1]) shapes.box(steel, side * (width - postWidth) / 2, height / 2, 0, postWidth, height, .22, .03);
      shapes.box(steel, 0, height, 0, width, .13, .22, .03);
      shapes.box(0xaebfc8, 0, .015, 0, width, .03, .24, .005);
    });
    const lamp = (color: number) => solid(shapes => shapes.box(color, 0, height + .1, .02, .42, .13, .2, .04));
    this.wait = lamp(0xe2503f); this.go = lamp(0x57b947);
    // Panes are drawn from their post inwards, so sliding is a scale towards the post.
    const rail = .06, top = height - .07;
    for (const side of [-1, 1]) {
      const frame = solid(shapes => {
        const middle = -side * this.reach / 2;
        for (const y of [.06, top - rail / 2]) shapes.box(0xd7e3e9, middle, y, 0, this.reach, rail, .07, .005);
        for (const x of [-side * rail / 2, -side * (this.reach - rail / 2)]) shapes.box(0xd7e3e9, x, top / 2, 0, rail, top, .07, .005);
      });
      const glass = art.shadows.part(bake(shapes => {
        shapes.box(0xffffff, -side * this.reach / 2, top / 2, 0, this.reach - rail, top - rail, .01, .005);
      }), 5);
      glass.color.set(0x8fd3f2); glass.opacity = .5;
      this.root.add(glass);
      frame.position.x = glass.position.x = side * this.reach;
      this.panes.push({ frame, glass, side });
    }
  }

  pose(door: Pick<RescueGlassDoor, 'opened' | 'slide'>) {
    this.wait.visible = !door.opened; this.go.visible = door.opened;
    const eased = door.slide * door.slide * (3 - 2 * door.slide);
    for (const { frame, glass } of this.panes) frame.scale.x = glass.scale.x = 1 - (1 - folded) * eased;
  }

  destroy() { for (const geometry of this.geometries) geometry.dispose(); this.root.clear(); }
}
