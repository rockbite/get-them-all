import { Group, type BufferGeometry, type Vector3 } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { ease } from './BreathEffects';
import { block, combine } from './PaintedGeometry';
import { FighterStrike } from './FighterStrike';

export class EncounterArt {
  private readonly building = new Group();
  private rubbleSettled = false;
  private readonly chunks;
  readonly strike: FighterStrike;
  constructor(scene: EventClassScene) {
    scene.root.add(this.building);
    const paint = scene.paint(0.82);
    const part = (geometry: BufferGeometry) => scene.clay(geometry, paint);
    this.strike = new FighterStrike(part);
    this.chunks = [0, 1].flatMap((floor) =>
      [-1, 1].map((side) => {
        const blocks = [block(0, 0, 0, 0.8, 0.58, 1.28, floor ? 0xa1bac6 : 0xd8caba)];
        for (const x of [-0.23, 0.23]) {
          blocks.push(
            block(x, 0.04, 0.65, 0.22, 0.28, 0.036, 0x466376),
            block(x, 0.04, -0.65, 0.22, 0.28, 0.036, 0x466376),
          );
        }
        blocks.push(block(side * 0.41, 0.04, 0, 0.035, 0.29, 0.46, 0x466376));
        if (floor) blocks.push(block(0, 0.34, 0, 0.92, 0.13, 1.43, 0xdfebe8));
        const node = part(combine(blocks));
        this.building.add(node);
        return { node, side, floor };
      }),
    );
  }
  house(point: Vector3, age: number) {
    this.building.position.copy(point);
    if (age >= 1.6 && this.rubbleSettled) return;
    this.rubbleSettled = age >= 1.6;
    for (const { node, side, floor } of this.chunks) {
      // The struck wall buckles first. The opposite roof half hangs briefly, then lands on edge.
      const lag = (side + 1) * .075 + floor * .16;
      const local = age - lag;
      const buckle = ease(0, .13, local) * (1 - ease(.13, .39, local));
      const fall = Math.min(1, Math.max(0, (local - .10) / (.61 + floor * .19)));
      const slide = 1 - (1 - fall) ** 2;
      const landed = local - (.71 + floor * .19);
      const settle = Math.sin(Math.PI * ease(0, .20, landed)) * .065;
      const rest = .17 + floor * .09;
      const start = .29 + .58 * floor;
      node.position.set(
        side * (.4 + (.47 + .46 * floor) * slide) - .12 * buckle,
        start + (rest - start) * fall * fall + floor * .16 * Math.sin(Math.PI * fall) + settle,
        (floor - .4) * (side + .45) * .55 * slide,
      );
      node.rotation.set((floor - .37) * .68 * fall, side * .39 * slide,
        side * ((.43 + floor * .70) * fall - .09 * buckle - settle));
      const crush = ease(.10, .86, local);
      node.scale.set(1 - .21 * crush, 1 - (.67 - .12 * floor) * crush - .09 * buckle, 1 - .2 * crush);
    }
  }
}
