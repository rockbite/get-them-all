import { Vector3 } from 'three/webgpu';
import type { World } from '../World';
import { ClayShapes } from '../arrivals/ClayShapes';
import { ClayPart } from '../batch/ClayBatch';
import { busPalette } from './stationColors';

export const traderArt = 'bellhop';

/** The porter parks a luggage trolley on the safe side of the gate wall while offering a trade. */
export class TradeCart {
  private readonly part: ClayPart;
  readonly porter = { id: traderArt, position: new Vector3() };
  private readonly point = new Vector3();

  constructor(private readonly world: World) {
    const toy = new ClayShapes();
    const { ivory, trim, metal, tire } = busPalette;
    for (const x of [-.54, .54]) {
      for (const z of [-.26, .26]) toy.oval(tire, x, .13, z, .24, .25, .18);
      toy.box(metal, x, .79, -.32, .07, 1.17, .07);
    }
    toy.box(metal, 0, 1.36, -.32, 1.14, .09, .09);
    toy.box(ivory, 0, .27, 0, 1.38, .17, .86);
    toy.box(ivory, -.10, .56, 0, 1.02, .43, .65, .06);
    toy.box(ivory, -.18, .93, -.04, .76, .32, .50, .06);
    for (const x of [-.4, .06]) toy.box(trim, x, .93, -.04, .075, .33, .515, .025);
    this.part = new ClayPart(toy.bake(), world.art.clay.paint(.96));
    this.part.name = 'Trade cart';
    this.part.visible = false;
    world.scene.add(this.part);
    world.art.clay.replaceParts([], [this.part]);
  }

  place(available: boolean) {
    this.part.visible = available;
    if (!available) return;
    const { gate } = this.world;
    const along = gate.radius + 1.6;
    const x = Math.cos(gate.wallAngle), z = Math.sin(gate.wallAngle);
    this.part.position.set(gate.offsetX - x * along + z * 1.65, .035, gate.offsetZ - z * along - x * 1.65);
    this.part.rotation.y = -gate.wallAngle;
    this.porter.position.copy(this.part.position);
    this.porter.position.x += x * 1.15;
    this.porter.position.z += z * 1.15;
  }

  project(height: number, lift: number) {
    this.point.copy(this.part.position).lerp(this.porter.position, .5);
    this.point.y += lift;
    this.point.project(this.world.camera);
    this.point.set((this.point.x + 1) * 195, (1 - this.point.y) * height / 2, this.point.z);
    return this.point;
  }

  hit(x: number, y: number, height: number) {
    const px = (x + .5) * 390, py = (y + .5) * height;
    // Include the trolley, porter and the floating exchange symbol at every camera zoom.
    const bottom = this.project(height, 0).y;
    const top = this.project(height, 1.85);
    const halfWidth = Math.max(20, (bottom - top.y) * .75);
    return this.part.visible && Math.abs(px - top.x) <= halfWidth && py >= top.y - 15 && py <= bottom + 5;
  }

  destroy() {
    this.world.art.clay.replaceParts([this.part], []);
    this.part.removeFromParent();
    this.part.geometry.dispose();
  }
}
