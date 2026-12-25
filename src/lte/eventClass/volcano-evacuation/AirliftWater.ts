import { BufferGeometry, Float32BufferAttribute, type Group, type Vector3 } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { clamp } from './Timing';

const start = 1.47,
  fallTime = 0.53,
  stop = 3.17;
const impact = start + fallTime,
  cutoff = stop + fallTime;
const jetSides = 16,
  jetRows = 13,
  lipSides = 48,
  lipRows = 6;
const sprays = 34,
  beads = 15,
  dropSides = 5;
const dropX = Array.from({ length: dropSides }, (_, i) => Math.sin((i * 2 * Math.PI) / dropSides));
const dropZ = Array.from({ length: dropSides }, (_, i) => Math.cos((i * 2 * Math.PI) / dropSides));

// The curtain, rolling splash rim and ballistic drops occupy a single retained
// clay part. Each frame is sampled from encounter time so a reload can resume mid-pour.
export class AirliftWater {
  private readonly part;
  private readonly positions;
  private readonly colors;
  private cursor = 0;

  constructor(scene: EventClassScene, parent: Group) {
    const indices: number[] = [],
      normals: number[] = [];
    function band(rows: number, sides: number) {
      const start = normals.length / 3;
      for (let row = 0; row < rows; row++) {
        for (let j = 0; j < sides; j++) {
          const theta = (j * 2 * Math.PI) / sides;
          normals.push(Math.sin(theta), 0.32, Math.cos(theta));
          if (!row) continue;
          const a = start + (row - 1) * sides + j;
          const b = start + (row - 1) * sides + ((j + 1) % sides);
          indices.push(a, b, a + sides, b, b + sides, a + sides);
        }
      }
    }
    band(jetRows, jetSides);
    band(lipRows, lipSides);
    for (let i = 0; i < sprays + beads; i++) {
      const head = normals.length / 3;
      normals.push(0, 1, 0, 0, -1, 0);
      for (let j = 0; j < dropSides; j++) {
        normals.push(dropX[j], 0.45, dropZ[j], dropX[j], -0.45, dropZ[j]);
        const a = head + 2 + j * 2,
          b = head + 2 + ((j + 1) % dropSides) * 2;
        indices.push(a, b, head, a + 1, head + 1, b + 1, a + 1, b + 1, a, b + 1, b, a);
      }
    }
    this.positions = new Float32BufferAttribute(new Float32Array(normals.length), 3);
    this.colors = new Float32BufferAttribute(new Float32Array(normals.length), 3);
    const g = new BufferGeometry();
    g.setAttribute('position', this.positions);
    g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    g.setAttribute('color', this.colors);
    g.setIndex(indices);
    this.part = scene.clay(g, scene.paint(0.24));
    this.part.name = 'Crater deluge';
    parent.add(this.part);
  }

  private point(x: number, y: number, z: number, foam: number) {
    this.positions.setXYZ(this.cursor, x, y, z);
    this.colors.setXYZ(this.cursor++, 0.008 + 0.94 * foam * foam, 0.426 + 0.725 * foam, 1.36);
  }

  private drop(x: number, y: number, z: number, radius: number, h: number, foam: number) {
    this.point(x, y + h, z, 1);
    this.point(x, y - h, z, foam * 0.3);
    for (let j = 0; j < dropSides; j++) {
      const u = dropX[j] * radius,
        v = dropZ[j] * radius;
      this.point(x + u * 0.73, y + h * 0.37, z + v * 0.73, foam);
      this.point(x + u, y - h * 0.34, z + v, foam * 0.63);
    }
  }

  private curtain(t: number, nozzle: Vector3) {
    const bottom = clamp((t - start) / fallTime),
      top = clamp((t - stop) / fallTime);
    for (let i = 0; i < jetRows; i++) {
      const u = bottom - (i * (bottom - top)) / (jetRows - 1);
      const travel = 0.35 * u + 0.65 * u * u;
      const x = nozzle.x * (1 - u),
        z = nozzle.z * (1 - u);
      const y = nozzle.y * (1 - travel);
      const age = t - fallTime * u;
      const strength = clamp((age - start) * 14) * clamp((stop - age) * 14);
      const r = (0.294 + 0.26 * u * u) * Math.sqrt(strength);
      for (let j = 0; j < jetSides; j++) {
        const angle = (j * 2 * Math.PI) / jetSides;
        const wobble = Math.sin(3 * angle + 14 * age) + 0.65 * Math.sin(5 * angle - age * 23);
        const radius = r * (1 + wobble * (0.05 + 0.085 * u));
        const foam = 0.18 + 0.58 * Math.max(0, wobble - 0.44);
        this.point(x + Math.sin(angle) * radius, y, z + Math.cos(angle) * radius, foam);
      }
    }
  }

  private crown(t: number) {
    const strength = clamp((t - impact) * 9) * clamp((cutoff + 0.15 - t) * 6);
    for (let i = 0; i < lipRows; i++) {
      for (let j = 0; j < lipSides; j++) {
        const angle = (j * 2 * Math.PI) / lipSides;
        const peak = (0.5 + 0.5 * Math.cos(8 * angle + 6 * t)) ** 2;
        const swell = 0.5 + 0.5 * Math.cos(5 * angle - 14 * t);
        const wave = peak * 0.76 + swell * 0.4;
        let r, y;
        switch (i) {
          case 0:
            r = 0.59;
            y = -0.217;
            break;
          case 1:
            r = 0.787 + wave * 0.167;
            y = wave * 0.055;
            break;
          case 2:
            r = 0.865 + wave * 0.443;
            y = 0.126 + wave * 0.342;
            break;
          case 3:
            r = 0.794 + wave * 0.413;
            y = 0.148 + wave * 0.336;
            break;
          case 4:
            r = 0.664 + wave * 0.097;
            y = 0.086;
            break;
          default:
            r = 0.33;
            y = 0.022;
        }
        r *= strength;
        this.point(r * Math.sin(angle), strength * y, r * Math.cos(angle), i === 2 || i === 3 ? 1 : 0.28);
      }
    }
  }

  update(t: number, nozzle: Vector3, target: Vector3) {
    this.part.visible = t >= start && t < cutoff + 0.76;
    if (!this.part.visible) return;
    this.part.position.copy(target);
    this.cursor = 0;
    this.curtain(t, nozzle);
    this.crown(t);
    for (let i = 0; i < beads; i++) {
      const u = ((t - start) / fallTime + i * 0.347) % 1;
      const angle = i * 2.4 + 1.8 * t;
      const travel = 0.35 * u + 0.65 * u * u;
      const distance = 0.29 + u * (0.37 + 0.08 * (i % 4));
      const age = t - u * fallTime;
      const size = age >= start && age < stop ? (0.045 + 0.015 * (i % 3)) * Math.sin(u * Math.PI) : 0;
      this.drop(
        nozzle.x * (1 - u) + Math.cos(angle) * distance,
        nozzle.y * (1 - travel),
        nozzle.z * (1 - u) + Math.sin(angle) * distance,
        size,
        size * 2.67,
        0.82
      );
    }
    for (let i = 0; i < sprays; i++) {
      const duration = 0.53 + 0.055 * (i % 5);
      const u = ((t - impact) / duration + 0.3521 * i) % 1;
      const angle = 2.4 * i + t * 0.54;
      const distance = 0.63 + u * (1.09 + 0.116 * (i % 7));
      const y = u * (3.4 + 1.09 * (i % 4)) - 8.3 * u * u;
      const age = t - u * duration;
      const size = t >= impact && age >= impact && age < cutoff ? (0.064 + 0.026 * (i % 3)) * (1 - u * u) : 0;
      this.drop(Math.cos(angle) * distance, y, Math.sin(angle) * distance, size, size * 1.33, i % 2 ? 0.3 : 0.87);
    }
    this.part.needsUpdate = true;
  }
}
