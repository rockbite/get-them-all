import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Matrix4,
  Vector3,
  Float32BufferAttribute,
  SphereGeometry,
} from 'three/webgpu';
import type { EventClassScene } from '../EventClass';

/** Bake the primitives of one moving part together, retaining smooth normals and indices. */
export class Shapes {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];

  private add(g: BufferGeometry, hex: number) {
    const tint = new Color(hex),
      offset = this.positions.length / 3;
    const p = g.getAttribute('position'),
      n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      this.positions.push(p.getX(i), p.getY(i), p.getZ(i));
      this.normals.push(n.getX(i), n.getY(i), n.getZ(i));
      this.colors.push(tint.r, tint.g, tint.b);
    }
    for (const index of g.index!.array) this.indices.push(index + offset);
    g.dispose();
    return this;
  }

  /** Append an authored mesh that carries its own vertex colours. Light above 1 makes it glow. */
  model(g: BufferGeometry, light = 1) {
    const offset = this.positions.length / 3;
    const p = g.getAttribute('position'),
      n = g.getAttribute('normal'),
      c = g.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      this.positions.push(p.getX(i), p.getY(i), p.getZ(i));
      this.normals.push(n.getX(i), n.getY(i), n.getZ(i));
      this.colors.push(c.getX(i) * light, c.getY(i) * light, c.getZ(i) * light);
    }
    if (g.index) for (const index of g.index.array) this.indices.push(index + offset);
    else for (let i = 0; i < p.count; i++) this.indices.push(i + offset);
    return this;
  }

  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, pitch = 0) {
    return this.add(new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).translate(x, y, z), color);
  }

  oval(color: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, sides = 12, pitch = 0) {
    const size = Math.max(rx, ry, rz);
    const segments =
      sides >= 16 ? Math.min(sides, 18) : Math.min(sides, size < 0.1 ? 5 : size < 0.21 ? 7 : size < 0.34 ? 9 : 14);
    return this.add(
      new SphereGeometry(1, segments, segments <= 7 ? 3 : segments <= 10 ? 4 : 7)
        .scale(rx, ry, rz)
        .rotateX(pitch)
        .translate(x, y, z),
      color
    );
  }

  /** A turned profile is listed from the bottom centre to the rim, then back across the top. */
  turn(rows: [number, number, number][], sides = 20) {
    return this.surface(
      rows.map(([height, radius, tint]) => [height, 0, radius, radius, tint]),
      sides,
      1,
      true
    );
  }

  /** Rounded coach sections along X, each with its own height, half axes and pigment. */
  coach(rows: [number, number, number, number, number][], sides = 16, exponent = 0.55) {
    return this.surface(rows, Math.min(sides, 16), exponent, false);
  }

  private surface(rows: number[][], sides: number, exponent: number, vertical: boolean) {
    const points: number[] = [],
      faces: number[] = [];
    const curve = (n: number) => Math.sign(n) * Math.abs(n) ** exponent;
    const offset = this.positions.length / 3;
    for (const [j, [along, mid, h, w, tint]] of rows.entries()) {
      const c = new Color(tint);
      for (let i = 0; i < sides; i++) {
        const a = (i * 2 * Math.PI) / sides,
          u = curve(Math.sin(a)) * h,
          v = curve(Math.cos(a)) * w;
        if (vertical) points.push(u, along, v);
        else points.push(along, mid + u, v);
        this.colors.push(c.r, c.g, c.b);
        if (!j) continue;
        const k = (j - 1) * sides + i,
          l = (j - 1) * sides + ((i + 1) % sides);
        // At the axis the circle collapses to a pole. Emit only the fan half of each quad.
        if (rows[j - 1][2] || rows[j - 1][3]) {
          if (vertical) faces.push(k, l, l + sides);
          else faces.push(k, l + sides, l);
        }
        if (h || w) {
          if (vertical) faces.push(k, l + sides, k + sides);
          else faces.push(k, k + sides, l + sides);
        }
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(points, 3));
    g.setIndex(faces);
    g.computeVertexNormals();
    const normals = g.getAttribute('normal');
    for (let i = 0; i < normals.count; i++) this.normals.push(normals.getX(i), normals.getY(i), normals.getZ(i));
    for (const p of points) this.positions.push(p);
    for (const f of faces) this.indices.push(f + offset);
    g.dispose();
    return this;
  }

  // Smooth strips carry their pigment and baked surface normals directly into the clay batch.
  // Rows run from left to right as viewed from outside the part, bottom row first.
  strip(rows: number[][][], closed = false) {
    const pos: number[] = [],
      indices: number[] = [];
    const stride = rows[0].length,
      start = this.positions.length / 3;
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i < stride; i++) {
        const [x, y, z, hex, light = 1] = rows[j][i],
          c = new Color(hex);
        pos.push(x, y, z);
        this.colors.push(c.r * light, c.g * light, c.b * light);
        if (!j || (!closed && i + 1 === stride)) continue;
        const a = (j - 1) * stride + i,
          b = (j - 1) * stride + ((i + 1) % stride);
        indices.push(a, b, a + stride, b, b + stride, a + stride);
      }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    for (const p of pos) this.positions.push(p);
    for (const n of geo.getAttribute('normal').array) this.normals.push(n);
    for (const f of indices) this.indices.push(f + start);
    geo.dispose();
    return this;
  }

  // A rounded rectangle swept along Y. The last column controls the length of the nose fillet.
  shell(rows: number[][], steps = 4) {
    return this.strip(
      rows.map(([y, tail, nose, w, r, c, front = r]) => {
        const ring: number[][] = [];
        for (let q = 0; q < 4; q++)
          for (let i = 0; i <= steps; i++) {
            const a = (q + i / steps) * Math.PI * 0.5;
            const x = q < 2 ? nose - front : tail + r,
              z = q === 0 || q === 3 ? w - r : r - w;
            ring.push([x + Math.sin(a) * (q < 2 ? front : r), y, z + Math.cos(a) * r, c]);
          }
        return ring;
      }),
      true
    );
  }

  // Inset glass and painted decals sit in shallow relief.
  relief(x: number, y: number, z: number, w: number, h: number, c: number, n = 10, exponent = 1) {
    const start = this.positions.length / 3;
    const f = (v: number) => Math.sign(v) * Math.abs(v) ** exponent;
    for (let i = 0; i <= n; i++) {
      const a = (i * 2 * Math.PI) / n,
        u = i === n ? 0 : f(Math.cos(a)),
        v = i === n ? 0 : f(Math.sin(a));
      const shade = 0.8 + v * 0.32,
        tint = new Color(c);
      this.positions.push(x + u * w, y + v * h, z);
      this.normals.push(u * 0.38, v * 0.36, 0.91);
      this.colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
      if (i < n) this.indices.push(start + n, start + i, start + ((i + 1) % n));
    }
    return this;
  }

  mount(part: Shapes, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0) {
    const pose = new Matrix4()
      .makeRotationY(yaw)
      .multiply(new Matrix4().makeRotationX(pitch))
      .multiply(new Matrix4().makeRotationZ(roll))
      .setPosition(x, y, z);
    const v = new Vector3(),
      start = this.positions.length / 3;
    for (let i = 0; i < part.positions.length; i += 3) {
      v.fromArray(part.positions, i).applyMatrix4(pose);
      this.positions.push(v.x, v.y, v.z);
      v.fromArray(part.normals, i).transformDirection(pose);
      this.normals.push(v.x, v.y, v.z);
      this.colors.push(part.colors[i], part.colors[i + 1], part.colors[i + 2]);
    }
    for (const index of part.indices) this.indices.push(start + index);
    return this;
  }

  surfaceData() {
    return { positions: this.positions, normals: this.normals, indices: this.indices };
  }

  part(scene: EventClassScene, gloss = true, occlusion?: string) {
    if (occlusion && occlusion.length * 3 !== this.positions.length) throw Error('Rebake station occlusion');
    // Bake the cool sky reflection and narrow warm studio strip into the shared clay.
    if (gloss)
      for (let i = 0; i < this.normals.length; i += 3) {
        const x = this.normals[i],
          y = this.normals[i + 1],
          z = this.normals[i + 2];
        const key = Math.max(0, 0.42 * x + 0.8 * y - 0.43 * z) ** 22;
        const rim = Math.max(0, -0.68 * x + 0.57 * y + 0.46 * z) ** 19;
        const ao = occlusion ? (occlusion.charCodeAt(i / 3) - 48) / 63 : 1;
        const shade = (0.702 + 0.209 * y + 0.028 * x) * ao;
        const highlight = Math.max(0, 0.73 * y - 0.681 * z) ** 27;
        if (this.colors[i + 1] > 0.82 && this.colors[i + 2] < 0.55 && this.colors[i] > 0.47) {
          this.colors[i] *= 2.15;
          this.colors[i + 1] *= 1.6;
          continue;
        }
        // Limit the broad white specular band on glass. Window glints are authored in the surface.
        const clearcoat = this.colors[i + 2] > this.colors[i] * 1.6 ? 0.09 : 0.37;
        this.colors[i] = this.colors[i] * shade + (clearcoat * key + 0.22 * rim + 0.197 * highlight) * ao;
        this.colors[i + 1] =
          this.colors[i + 1] * (shade + 0.01) + (clearcoat * 0.76 * key + 0.17 * rim + 0.119 * highlight) * ao;
        this.colors[i + 2] =
          this.colors[i + 2] * (shade + 0.09) +
          (clearcoat * key + 0.38 * rim + 0.137 * highlight + 0.016 * (1 - y)) * ao;
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    return scene.clay(g, scene.paint(gloss ? 0.51 : 0.84));
  }
}
