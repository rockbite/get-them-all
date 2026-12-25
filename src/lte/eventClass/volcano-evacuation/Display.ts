import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { Shapes } from './Shapes';

// These digits face the camera like the Alien Pickup passenger display. The
// board stays at a constant logical size and counts DOWN as people leave.
const masks = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
const bars = [
  [0, 5, 6, 2],
  [3, 2.5, 2, 5],
  [3, -2.5, 2, 5],
  [0, -5, 6, 2],
  [-3, -2.5, 2, 5],
  [-3, 2.5, 2, 5],
  [0, 0, 6, 2],
];

export class Display {
  private readonly sign;
  private readonly digits;
  private readonly points = new Float32BufferAttribute(new Float32Array(10 * 7 * 4 * 3), 3);
  private last = -1;
  private pulse = 0;
  constructor(private readonly scene: EventClassScene) {
    this.sign = new Shapes()
      .box(0x302845, 0, 0, 0, 44, 20, 1)
      .oval(0xffffff, -13, 3, 1, 3.1, 3.1, 1)
      .oval(0xffffff, -13, -3, 1, 4.4, 2.8, 1)
      .part(scene, false);
    this.sign.name = 'Petrified passengers';
    const g = new BufferGeometry(),
      indices: number[] = [],
      normals: number[] = [];
    for (let i = 0; i < this.points.count; i += 4) {
      indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
      for (let j = 0; j < 4; j++) normals.push(0, 0, 1);
    }
    g.setAttribute('position', this.points);
    g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    g.setIndex(indices);
    this.digits = scene.clay(g, scene.paint(0.77));
    this.digits.paint.color.setRGB(1.8, 0.39, 0.045);
    this.sign.add(this.digits);
  }

  update(origin: Vector3, height: number, count: number, time: number, rescue: boolean) {
    const { sign, points, scene } = this;
    sign.visible = count > 0;
    if (!count) {
      this.last = 0;
      return;
    }
    if (this.last !== count) {
      if (count > this.last) this.pulse = time;
      this.last = count;
      const text = String(count),
        w = Math.min(10, 26 / text.length);
      let k = 0;
      for (let i = 0; i < text.length; i++) {
        const mask = masks[Number(text[i])];
        for (let j = 0; j < 7; j++) {
          if (!(mask & (1 << j))) continue;
          const [x, y, span, h] = bars[j];
          const mid = 6 + (i - (text.length - 1) / 2 + x / 10) * w,
            half = (span * w) / 20;
          points.setXYZ(k++, mid - half, y - h / 2, 1);
          points.setXYZ(k++, mid + half, y - h / 2, 1);
          points.setXYZ(k++, mid + half, y + h / 2, 1);
          points.setXYZ(k++, mid - half, y + h / 2, 1);
        }
      }
      points.array.fill(0, k * 3);
      this.digits.needsUpdate = true;
    }
    const pixel = 2 / (390 * scene.camera.projectionMatrix.elements[0]);
    sign.quaternion.copy(scene.camera.quaternion);
    sign.position.copy(origin);
    sign.position.y += height;
    sign.translateY(14 * pixel);
    if (rescue) sign.translateX(-44 * pixel);
    // Place the total in front of the cone, along the camera axis.
    sign.translateZ(5.8);
    sign.scale.setScalar(pixel * (1 + 0.19 * Math.max(0, 1 - (time - this.pulse) / 0.27)));
  }
}
