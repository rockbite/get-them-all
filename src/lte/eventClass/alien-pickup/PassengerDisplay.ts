import { BufferGeometry, Float32BufferAttribute, type Object3D } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { Shapes } from './Shapes';

// Seven-segment display on the saucer. The housing, silhouette and lit
// segments stay in the same clay batch as the pilot.
const digits = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
const segments = [
  [0, 5, 6, 2],
  [3, 2.5, 2, 5],
  [3, -2.5, 2, 5],
  [0, -5, 6, 2],
  [-3, -2.5, 2, 5],
  [-3, 2.5, 2, 5],
  [0, 0, 6, 2],
];

export class PassengerDisplay {
  private readonly plate;
  private readonly lights;
  private readonly positions = new Float32BufferAttribute(new Float32Array(10 * 7 * 4 * 3), 3);
  private last = 0;
  private pulse = 0;

  constructor(private readonly scene: EventClassScene) {
    this.plate = new Shapes()
      .box(0x302845, 0, 0, 0, 44, 20, 1)
      .oval(0xf3efff, -13, 3, 1, 3.1, 3.1, 1)
      .oval(0xf3efff, -13, -3, 1, 4.4, 2.8, 1)
      .part(scene, false);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.positions);
    const indices: number[] = [],
      normals: number[] = [];
    for (let i = 0; i < this.positions.count; i += 4) {
      indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
      for (let j = 0; j < 4; j++) normals.push(0, 0, 1);
    }
    geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    geometry.setIndex(indices);
    const paint = scene.paint(0.82);
    paint.color.setHex(0xd8ff72);
    this.lights = scene.clay(geometry, paint);
    this.plate.add(this.lights);
  }

  update(ship: Object3D, count: number, time: number) {
    const { plate, scene } = this;
    plate.visible = ship.visible && count > 0;
    if (!plate.visible) {
      this.last = 0;
      return;
    }
    if (count !== this.last) {
      this.last = count;
      this.pulse = time;
      const text = String(count);
      const width = Math.min(10, 26 / text.length);
      let cursor = 0;
      for (let i = 0; i < text.length; i++) {
        const mask = digits[Number(text[i])];
        for (let j = 0; j < 7; j++) {
          if (!(mask & (1 << j))) continue;
          const [x, y, w, h] = segments[j];
          const cx = 6 + (i - (text.length - 1) / 2 + x / 10) * width;
          const half = (w * width) / 20;
          this.positions.setXYZ(cursor++, cx - half, y - h / 2, 1);
          this.positions.setXYZ(cursor++, cx + half, y - h / 2, 1);
          this.positions.setXYZ(cursor++, cx + half, y + h / 2, 1);
          this.positions.setXYZ(cursor++, cx - half, y + h / 2, 1);
        }
      }
      this.positions.array.fill(0, cursor * 3);
      this.lights.needsUpdate = true;
    }
    const pixel = 2 / (390 * scene.camera.projectionMatrix.elements[0]);
    plate.quaternion.copy(scene.camera.quaternion);
    plate.position.copy(ship.position);
    plate.translateY(2.28 + pixel * 6);
    plate.translateZ(1.2);
    plate.scale.setScalar(pixel * (1 + 0.18 * Math.max(0, 1 - (time - this.pulse) / 0.28)));
  }
}
