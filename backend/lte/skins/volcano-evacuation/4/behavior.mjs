export const apiVersion = 1;
function packageExports(host) {
"use strict";
var behavior = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/lte/eventClass/volcano-evacuation/index.ts
  var index_exports = {};
  __export(index_exports, {
    createEvent: () => createEvent,
    validateConfig: () => validateConfig
  });

  // event-host:three/webgpu
  var { AnimationMixer, Bone, Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Frustum, Group, LinearFilter, LoopOnce, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardMaterial, SkinnedMesh, SphereGeometry, TSL, Vector3 } = host["three/webgpu"];

  // src/lte/eventClass/volcano-evacuation/Shapes.ts
  var Shapes = class {
    positions = [];
    normals = [];
    colors = [];
    indices = [];
    add(g, hex) {
      const tint = new Color(hex), offset = this.positions.length / 3;
      const p = g.getAttribute("position"), n = g.getAttribute("normal");
      for (let i = 0; i < p.count; i++) {
        this.positions.push(p.getX(i), p.getY(i), p.getZ(i));
        this.normals.push(n.getX(i), n.getY(i), n.getZ(i));
        this.colors.push(tint.r, tint.g, tint.b);
      }
      for (const index of g.index.array) this.indices.push(index + offset);
      g.dispose();
      return this;
    }
    /** Append an authored mesh that carries its own vertex colours. Light above 1 makes it glow. */
    model(g, light2 = 1) {
      const offset = this.positions.length / 3;
      const p = g.getAttribute("position"), n = g.getAttribute("normal"), c = g.getAttribute("color");
      for (let i = 0; i < p.count; i++) {
        this.positions.push(p.getX(i), p.getY(i), p.getZ(i));
        this.normals.push(n.getX(i), n.getY(i), n.getZ(i));
        this.colors.push(c.getX(i) * light2, c.getY(i) * light2, c.getZ(i) * light2);
      }
      if (g.index) for (const index of g.index.array) this.indices.push(index + offset);
      else for (let i = 0; i < p.count; i++) this.indices.push(i + offset);
      return this;
    }
    box(color, x, y, z, w, h, d, roll = 0, pitch = 0) {
      return this.add(new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).translate(x, y, z), color);
    }
    oval(color, x, y, z, rx, ry, rz, sides3 = 12, pitch = 0) {
      const size = Math.max(rx, ry, rz);
      const segments2 = sides3 >= 16 ? Math.min(sides3, 18) : Math.min(sides3, size < 0.1 ? 5 : size < 0.21 ? 7 : size < 0.34 ? 9 : 14);
      return this.add(
        new SphereGeometry(1, segments2, segments2 <= 7 ? 3 : segments2 <= 10 ? 4 : 7).scale(rx, ry, rz).rotateX(pitch).translate(x, y, z),
        color
      );
    }
    /** A turned profile is listed from the bottom centre to the rim, then back across the top. */
    turn(rows, sides3 = 20) {
      return this.surface(
        rows.map(([height, radius, tint]) => [height, 0, radius, radius, tint]),
        sides3,
        1,
        true
      );
    }
    /** Rounded coach sections along X, each with its own height, half axes and pigment. */
    coach(rows, sides3 = 16, exponent = 0.55) {
      return this.surface(rows, Math.min(sides3, 16), exponent, false);
    }
    surface(rows, sides3, exponent, vertical) {
      const points = [], faces = [];
      const curve = (n) => Math.sign(n) * Math.abs(n) ** exponent;
      const offset = this.positions.length / 3;
      for (const [j, [along, mid, h, w, tint]] of rows.entries()) {
        const c = new Color(tint);
        for (let i = 0; i < sides3; i++) {
          const a = i * 2 * Math.PI / sides3, u = curve(Math.sin(a)) * h, v = curve(Math.cos(a)) * w;
          if (vertical) points.push(u, along, v);
          else points.push(along, mid + u, v);
          this.colors.push(c.r, c.g, c.b);
          if (!j) continue;
          const k = (j - 1) * sides3 + i, l = (j - 1) * sides3 + (i + 1) % sides3;
          if (rows[j - 1][2] || rows[j - 1][3]) {
            if (vertical) faces.push(k, l, l + sides3);
            else faces.push(k, l + sides3, l);
          }
          if (h || w) {
            if (vertical) faces.push(k, l + sides3, k + sides3);
            else faces.push(k, k + sides3, l + sides3);
          }
        }
      }
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(points, 3));
      g.setIndex(faces);
      g.computeVertexNormals();
      const normals = g.getAttribute("normal");
      for (let i = 0; i < normals.count; i++) this.normals.push(normals.getX(i), normals.getY(i), normals.getZ(i));
      for (const p of points) this.positions.push(p);
      for (const f of faces) this.indices.push(f + offset);
      g.dispose();
      return this;
    }
    // Smooth strips carry their pigment and baked surface normals directly into the clay batch.
    // Rows run from left to right as viewed from outside the part, bottom row first.
    strip(rows, closed = false) {
      const pos = [], indices = [];
      const stride = rows[0].length, start2 = this.positions.length / 3;
      for (let j = 0; j < rows.length; j++)
        for (let i = 0; i < stride; i++) {
          const [x, y, z, hex, light2 = 1] = rows[j][i], c = new Color(hex);
          pos.push(x, y, z);
          this.colors.push(c.r * light2, c.g * light2, c.b * light2);
          if (!j || !closed && i + 1 === stride) continue;
          const a = (j - 1) * stride + i, b = (j - 1) * stride + (i + 1) % stride;
          indices.push(a, b, a + stride, b, b + stride, a + stride);
        }
      const geo = new BufferGeometry();
      geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      for (const p of pos) this.positions.push(p);
      for (const n of geo.getAttribute("normal").array) this.normals.push(n);
      for (const f of indices) this.indices.push(f + start2);
      geo.dispose();
      return this;
    }
    // A rounded rectangle swept along Y. The last column controls the length of the nose fillet.
    shell(rows, steps = 4) {
      return this.strip(
        rows.map(([y, tail, nose, w, r, c, front = r]) => {
          const ring = [];
          for (let q = 0; q < 4; q++)
            for (let i = 0; i <= steps; i++) {
              const a = (q + i / steps) * Math.PI * 0.5;
              const x = q < 2 ? nose - front : tail + r, z = q === 0 || q === 3 ? w - r : r - w;
              ring.push([x + Math.sin(a) * (q < 2 ? front : r), y, z + Math.cos(a) * r, c]);
            }
          return ring;
        }),
        true
      );
    }
    // Inset glass and painted decals sit in shallow relief.
    relief(x, y, z, w, h, c, n = 10, exponent = 1) {
      const start2 = this.positions.length / 3;
      const f = (v) => Math.sign(v) * Math.abs(v) ** exponent;
      for (let i = 0; i <= n; i++) {
        const a = i * 2 * Math.PI / n, u = i === n ? 0 : f(Math.cos(a)), v = i === n ? 0 : f(Math.sin(a));
        const shade = 0.8 + v * 0.32, tint = new Color(c);
        this.positions.push(x + u * w, y + v * h, z);
        this.normals.push(u * 0.38, v * 0.36, 0.91);
        this.colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
        if (i < n) this.indices.push(start2 + n, start2 + i, start2 + (i + 1) % n);
      }
      return this;
    }
    mount(part, x, y, z, yaw = 0, pitch = 0, roll = 0) {
      const pose = new Matrix4().makeRotationY(yaw).multiply(new Matrix4().makeRotationX(pitch)).multiply(new Matrix4().makeRotationZ(roll)).setPosition(x, y, z);
      const v = new Vector3(), start2 = this.positions.length / 3;
      for (let i = 0; i < part.positions.length; i += 3) {
        v.fromArray(part.positions, i).applyMatrix4(pose);
        this.positions.push(v.x, v.y, v.z);
        v.fromArray(part.normals, i).transformDirection(pose);
        this.normals.push(v.x, v.y, v.z);
        this.colors.push(part.colors[i], part.colors[i + 1], part.colors[i + 2]);
      }
      for (const index of part.indices) this.indices.push(start2 + index);
      return this;
    }
    surfaceData() {
      return { positions: this.positions, normals: this.normals, indices: this.indices };
    }
    part(scene, gloss = true, occlusion) {
      if (occlusion && occlusion.length * 3 !== this.positions.length) throw Error("Rebake station occlusion");
      if (gloss)
        for (let i = 0; i < this.normals.length; i += 3) {
          const x = this.normals[i], y = this.normals[i + 1], z = this.normals[i + 2];
          const key = Math.max(0, 0.42 * x + 0.8 * y - 0.43 * z) ** 22;
          const rim2 = Math.max(0, -0.68 * x + 0.57 * y + 0.46 * z) ** 19;
          const ao = occlusion ? (occlusion.charCodeAt(i / 3) - 48) / 63 : 1;
          const shade = (0.702 + 0.209 * y + 0.028 * x) * ao;
          const highlight = Math.max(0, 0.73 * y - 0.681 * z) ** 27;
          if (this.colors[i + 1] > 0.82 && this.colors[i + 2] < 0.55 && this.colors[i] > 0.47) {
            this.colors[i] *= 2.15;
            this.colors[i + 1] *= 1.6;
            continue;
          }
          const clearcoat = this.colors[i + 2] > this.colors[i] * 1.6 ? 0.09 : 0.37;
          this.colors[i] = this.colors[i] * shade + (clearcoat * key + 0.22 * rim2 + 0.197 * highlight) * ao;
          this.colors[i + 1] = this.colors[i + 1] * (shade + 0.01) + (clearcoat * 0.76 * key + 0.17 * rim2 + 0.119 * highlight) * ao;
          this.colors[i + 2] = this.colors[i + 2] * (shade + 0.09) + (clearcoat * key + 0.38 * rim2 + 0.137 * highlight + 0.016 * (1 - y)) * ao;
        }
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
      g.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
      g.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
      g.setIndex(this.indices);
      return scene.clay(g, scene.paint(gloss ? 0.51 : 0.84));
    }
  };

  // src/lte/eventClass/volcano-evacuation/AirliftModel.ts
  var red = 16731185;
  var flame = 16740658;
  var saffron = 16764721;
  var cream = 16775399;
  var navy = 2568523;
  var steel = 5727879;
  function cabin() {
    const arc = [
      // Height fraction, width fraction, paint, glass
      [0, 0, 9315376],
      [0.046, 0.58, 12265008],
      [0.161, 0.87, red],
      [0.176, 0.884, saffron],
      [0.239, 0.94, saffron],
      [0.252, 0.948, cream],
      [0.337, 0.985, cream],
      [0.351, 0.99, red, navy],
      [0.4, 1, red, 1193560],
      [0.655, 0.993, red, 2193327],
      [0.752, 0.96, red, 3325151],
      [0.82, 0.914, red, 8776447],
      [0.879, 0.841, flame, 3443639],
      [0.912, 0.758, flame, navy],
      [0.933, 0.691, flame],
      [0.977, 0.482, flame],
      [0.995, 0.244, red]
    ];
    const sections = [
      // X, keel, crown, half beam, viewport
      [-1.48, -0.162, -0.162, 0, 0],
      [-1.453, -0.282, 0.014, 0.224, 1],
      [-1.37, -0.383, 0.219, 0.358, 1],
      [-1.215, -0.471, 0.47, 0.531, 1],
      [-1.04, -0.546, 0.631, 0.632, 1],
      [-0.847, -0.583, 0.736, 0.683, 1],
      [-0.615, -0.6, 0.79, 0.71, 1],
      [-0.587, -0.601, 0.793, 0.711, 0],
      [-0.505, -0.606, 0.8, 0.713, 0],
      [-0.48, -0.607, 0.801, 0.714, 2],
      [-0.097, -0.607, 0.807, 0.717, 2],
      [-0.071, -0.606, 0.807, 0.717, 0],
      [0.462, -0.564, 0.789, 0.703, 0],
      [0.727, -0.441, 0.735, 0.637, 0],
      [0.925, -0.243, 0.69, 0.505, 0],
      [1.12, 0.082, 0.6, 0.301, 0],
      [1.27, 0.283, 0.493, 0.101, 0],
      [1.32, 0.39, 0.39, 0, 0]
    ];
    return new Shapes().strip(
      sections.map(([x, low, high, width, pane2]) => {
        const ring = [];
        for (let j = 0; j < arc.length * 2 - 1; j++) {
          const rear = j < arc.length;
          const [h, w, paint2, glass2] = arc[rear ? j : arc.length * 2 - j - 1];
          const windshield = pane2 === 1 && !glass2 && h > 0.92;
          const glint = pane2 === 1 && h > 0.751 && h < 0.94 && Math.abs(x + 0.92 + (h - 0.8) * 1.96) < 0.102;
          const color = glint ? 12909311 : windshield ? h > 0.99 ? navy : 5422562 : pane2 && glass2 ? glass2 : paint2;
          ring.push([x, low + h * (high - low), (rear ? -w : w) * width, color]);
        }
        return ring;
      }),
      true
    );
  }
  function tanker() {
    const hull = cabin();
    hull.coach(
      [
        [-1.573, -0.245, 0, 0, 16775878],
        [-1.554, -0.245, 0.083, 0.111, 16773778],
        [-1.53, -0.245, 0.107, 0.144, cream],
        [-1.469, -0.245, 0.133, 0.176, navy],
        [-1.332, -0.245, 0.138, 0.194, red]
      ],
      9,
      0.85
    );
    hull.coach(
      [
        [0.81, 0.27, 0.34, 0.36, 12133920],
        [1.16, 0.361, 0.25, 0.248, red],
        [1.63, 0.412, 0.194, 0.205, red],
        [1.65, 0.414, 0.193, 0.203, cream],
        [1.82, 0.427, 0.18, 0.189, cream],
        [1.84, 0.43, 0.179, 0.187, red],
        [2.02, 0.449, 0.173, 0.172, red],
        [2.04, 0.45, 0.172, 0.171, cream],
        [2.21, 0.467, 0.16, 0.155, cream],
        [2.23, 0.47, 0.159, 0.154, red],
        [2.993, 0.56, 0.115, 0.088, flame],
        [3.09, 0.56, 0, 0, flame]
      ],
      10,
      0.85
    ).shell(
      [
        [0.041, 2.66, 2.775, 0.035, 0.024, red],
        [0.173, 2.61, 2.862, 0.057, 0.04, red],
        [0.58, 2.576, 3.006, 0.104, 0.077, red],
        [1.093, 2.864, 3.178, 0.077, 0.059, flame],
        [1.113, 2.883, 3.186, 0.075, 0.058, saffron],
        [1.246, 2.994, 3.208, 0.055, 0.037, saffron],
        [1.272, 3.046, 3.152, 3e-3, 2e-3, saffron]
      ],
      2
    );
    const wing = new Shapes().coach(
      [
        [-0.762, 0.012, 0, 0, red],
        [-0.715, 0.015, 0.054, 0.143, saffron],
        [-0.592, 5e-3, 0.061, 0.187, saffron],
        [-0.572, 4e-3, 0.063, 0.19, red],
        [0, 0, 0.08, 0.231, red],
        [0.572, 4e-3, 0.063, 0.19, red],
        [0.592, 5e-3, 0.061, 0.187, saffron],
        [0.715, 0.015, 0.054, 0.143, saffron],
        [0.762, 0.012, 0, 0, red]
      ],
      6,
      0.82
    );
    hull.mount(wing, 2.304, 0.52, 0, Math.PI / 2);
    hull.turn(
      [
        [0.74, 0.408, 8855346],
        [0.84, 0.362, red],
        [0.966, 0.288, flame],
        [0.99, 0.211, cream],
        [1.01, 0.156, steel],
        [1.025, 0.085, navy],
        [1.182, 0.075, navy]
      ],
      12
    );
    for (const sign of [-1, 1]) {
      const turbine = new Shapes().coach(
        [
          [-0.38, 0.014, 0, 0, navy],
          [-0.4, 0.014, 0.107, 0.09, navy],
          [-0.413, 0.014, 0.143, 0.131, cream],
          [-0.37, 0.014, 0.184, 0.16, cream],
          [-0.31, 0.014, 0.194, 0.17, red],
          [0.148, 2e-3, 0.18, 0.166, red],
          [0.466, -0.04, 0.12, 0.122, red],
          [0.48, -0.04, 0.116, 0.119, steel],
          [0.567, -0.037, 0.101, 0.108, navy],
          [0.568, -0.037, 0, 0, navy]
        ],
        9,
        0.83
      );
      hull.mount(turbine, 0.226, 0.76, 0.389 * sign);
      const mark = new Shapes().box(cream, 0, 0, 0, 0.184, 0.531, 0.037).box(cream, -0.179, 0, 0, 0.175, 0.181, 0.037).box(cream, 0.179, 0, 0, 0.175, 0.181, 0.037);
      hull.mount(mark, 0.281, 0.182, 0.704 * sign, 0.075 * sign, -0.093 * sign);
      const skid = new Shapes().coach(
        [
          [-1.171, 0.165, 0, 0, saffron],
          [-1.136, 0.151, 0.064, 0.062, saffron],
          [-1.016, 0.041, 0.067, 0.066, saffron],
          [-0.931, 0.017, 0.066, 0.066, navy],
          [-0.774, 0, 0.063, 0.063, navy],
          [0.792, 0, 0.064, 0.064, navy],
          [0.938, 0.04, 0.061, 0.06, navy],
          [0.97, 0.048, 0, 0, navy]
        ],
        7,
        1
      );
      hull.mount(skid, 0, -0.87, sign * 0.754);
      for (const x of [-0.695, 0.625]) hull.box(steel, x, -0.602, sign * 0.593, 0.116, 0.643, 0.096, 0, -0.543 * sign);
    }
    hull.shell(
      [
        [-0.795, -0.58, 0.518, 0.227, 0.184, navy],
        [-0.766, -0.739, 0.61, 0.365, 0.25, 625340],
        [-0.732, -0.818, 0.677, 0.432, 0.316, 2020081],
        [-0.561, -0.863, 0.688, 0.458, 0.336, 7010044],
        [-0.538, -0.854, 0.684, 0.457, 0.336, cream],
        [-0.386, -0.776, 0.562, 0.357, 0.28, cream]
      ],
      3
    ).turn(
      [
        [-0.86, 0, 1122622],
        [-0.86, 0.282, 471135],
        [-0.862, 0.338, cream],
        [-0.813, 0.376, steel],
        [-0.74, 0.382, navy]
      ],
      12
    );
    return hull;
  }
  var bladeRadius = 2.435;
  function rotor(tail) {
    const blades2 = new Shapes();
    const chord = tail ? 0.206 : 0.106;
    const blade = new Shapes().coach(
      [
        [0.096, 0, 0.027, 0.051, steel],
        [0.379, 0, 0.041, 0.075, steel],
        [0.576, 0, 0.036, chord * 1.12, navy],
        [2.11, 0.024, 0.027, chord, navy],
        [2.124, 0.025, 0.027, chord, saffron],
        [2.368, 0.039, 0.026, chord * 0.89, saffron],
        [bladeRadius, 0.055, 0, 0, saffron]
      ],
      6,
      0.62
    );
    for (let i = 0; i < 3; i++) blades2.mount(blade, 0, 0, 0, i * Math.PI * 2 / 3);
    blades2.turn(
      [
        [-0.09, 0, navy],
        [-0.066, 0.18, navy],
        [0.046, 0.215, steel],
        [0.101, 0.191, tail ? cream : red],
        [0.14, 0.122, tail ? cream : flame],
        [0.152, 0, cream]
      ],
      tail ? 8 : 12
    );
    return blades2;
  }

  // src/lte/eventClass/volcano-evacuation/Timing.ts
  var spill = { launch: 0.51, open: 1.53, set: 2.37, stone: 3.1, end: 5.2 };
  var sealing = 1.7;
  var sealed = 3;
  var collapse = 3.65;
  var rubble = 4.8;
  var reform = 3.4;
  var clamp = (v) => Math.min(1, Math.max(0, v));
  function ease(v) {
    const u = clamp(v);
    return u * u * (3 - 2 * u);
  }
  var windowed = (t, a, b, c, d) => ease((t - a) / (b - a)) - ease((t - c) / (d - c));

  // src/lte/eventClass/volcano-evacuation/AirliftMist.ts
  var vents = 14;
  var clouds = 36;
  var quads = 1 + vents + clouds;
  var blades = 3;
  var segments = 8;
  var vertices = 4 * quads + blades * (segments + 1) * 3;
  var AirliftMist = class {
    constructor(scene, parent) {
      this.scene = scene;
      const g = new BufferGeometry(), indices = [];
      const uv = new Float32BufferAttribute(new Float32Array(vertices * 2), 2);
      for (let i = 0; i < quads; i++) {
        const j = 4 * i;
        indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
        uv.setXY(j, -1, -1).setXY(j + 1, 1, -1).setXY(j + 2, 1, 1).setXY(j + 3, -1, 1);
      }
      for (let i = 0; i < blades; i++) {
        for (let j = 0; j < segments; j++) {
          const v = 4 * quads + 3 * (i * (segments + 1) + j);
          indices.push(v, v + 1, v + 3, v + 1, v + 4, v + 3, v + 1, v + 2, v + 4, v + 2, v + 5, v + 4);
        }
      }
      g.setIndex(indices);
      g.setAttribute("position", this.positions);
      g.setAttribute("color", this.colors);
      g.setAttribute("uv", uv);
      const mat = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        vertexColors: true,
        side: DoubleSide,
        forceSinglePass: true
      });
      mat.opacityNode = TSL.uv().dot(TSL.uv()).oneMinus().saturate().pow(0.85);
      mat.outputNode = scene.output;
      const mesh = new Mesh(g, mat);
      mesh.name = "Cooling mist";
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      parent.add(mesh);
      this.local.makeRotationY(-parent.rotation.y);
    }
    scene;
    positions = new Float32BufferAttribute(new Float32Array(vertices * 3), 3);
    colors = new Float32BufferAttribute(new Float32Array(vertices * 4), 4);
    local = new Matrix4();
    blades = new Matrix4();
    p = new Vector3();
    right = new Vector3();
    up = new Vector3();
    cursor = 0;
    puff(x, y, z, r, opacity) {
      const { right, up } = this;
      for (let i = 0; i < 4; i++) {
        const u = i === 0 || i === 3 ? -r : r, v = i < 2 ? -r : r;
        this.positions.setXYZ(
          this.cursor,
          x + right.x * u + up.x * v,
          y + right.y * u + up.y * v,
          z + right.z * u + up.z * v
        );
        if (i < 2) this.colors.setXYZW(this.cursor++, 0.46, 0.68, 0.96, opacity);
        else this.colors.setXYZW(this.cursor++, 1.23, 1.26, 1.32, opacity);
      }
    }
    trails(body, rotor2) {
      this.blades.multiplyMatrices(body.matrix, rotor2.matrix);
      for (let i = 0; i < blades; i++) {
        for (let j = 0; j <= segments; j++) {
          const f = j / segments, a = f * 0.94 - i * 2 * Math.PI / blades;
          const alpha = (1 - f) ** 2;
          for (let k = 0; k < 3; k++) {
            const r = k === 0 ? 0.29 : k === 1 ? 2.077 : bladeRadius;
            const p = this.p.set(r * Math.cos(a), 0.02, r * Math.sin(a)).applyMatrix4(this.blades);
            this.positions.setXYZ(this.cursor, p.x, p.y, p.z);
            if (k === 2) this.colors.setXYZW(this.cursor++, 1, 0.84, 0.15, alpha * 0.58);
            else this.colors.setXYZW(this.cursor++, 0.022, 0.043, 0.087, alpha * 0.37);
          }
        }
      }
    }
    update(t, body, rotor2) {
      this.cursor = 0;
      for (let i = 0; i < 4; i++) {
        this.positions.setXYZ(
          this.cursor,
          body.position.x + (i === 0 || i === 3 ? -2.15 : 2.15),
          0.048,
          body.position.z + (i < 2 ? -1.44 : 1.44)
        );
        this.colors.setXYZW(this.cursor++, 0.041, 0.025, 0.09, 0.29);
      }
      this.right.set(1, 0, 0).applyQuaternion(this.scene.camera.quaternion).transformDirection(this.local);
      this.up.set(0, 1, 0).applyQuaternion(this.scene.camera.quaternion).transformDirection(this.local);
      for (let i = 0; i < vents; i++) {
        const u = clamp((t - 2.036 - i * 0.122) / 0.856);
        const angle = 2.4 * i + 0.47 * u, r = 0.69 + u * (1.1 + 0.34 * (i % 3));
        const alpha = Math.sin(Math.PI * u);
        this.puff(r * Math.cos(angle), 4 + 1.21 * u, r * Math.sin(angle), 0.29 + u * 0.89, alpha * 0.88);
      }
      for (let i = 0; i < clouds; i++) {
        const u = clamp((t - 3.028 - 0.024 * i) / (1.29 - 0.012 * i));
        const angle = 2.4 * i + 0.59 * u;
        const r = 0.89 + 0.17 * (i % 4) + (0.55 + 0.6 * (i % 2)) * u;
        const y = 0.46 + 0.63 * (i % 5) + u * (1.68 + 0.24 * (i % 3)) + u * u * 1.87;
        const size = 0.54 + 0.96 * Math.sin(u * Math.PI) + 0.19 * (i % 3);
        const opacity = clamp(u * 4.3) * clamp((1 - u) * 2.1);
        this.puff(r * Math.cos(angle), y, r * Math.sin(angle), size, opacity * 0.86);
      }
      this.trails(body, rotor2);
      this.colors.needsUpdate = this.positions.needsUpdate = true;
    }
  };

  // src/lte/eventClass/volcano-evacuation/AirliftWater.ts
  var start = 1.47;
  var fallTime = 0.53;
  var stop = 3.17;
  var impact = start + fallTime;
  var cutoff = stop + fallTime;
  var jetSides = 16;
  var jetRows = 13;
  var lipSides = 48;
  var lipRows = 6;
  var sprays = 34;
  var beads = 15;
  var dropSides = 5;
  var dropX = Array.from({ length: dropSides }, (_, i) => Math.sin(i * 2 * Math.PI / dropSides));
  var dropZ = Array.from({ length: dropSides }, (_, i) => Math.cos(i * 2 * Math.PI / dropSides));
  var AirliftWater = class {
    part;
    positions;
    colors;
    cursor = 0;
    constructor(scene, parent) {
      const indices = [], normals = [];
      function band(rows, sides3) {
        const start2 = normals.length / 3;
        for (let row = 0; row < rows; row++) {
          for (let j = 0; j < sides3; j++) {
            const theta = j * 2 * Math.PI / sides3;
            normals.push(Math.sin(theta), 0.32, Math.cos(theta));
            if (!row) continue;
            const a = start2 + (row - 1) * sides3 + j;
            const b = start2 + (row - 1) * sides3 + (j + 1) % sides3;
            indices.push(a, b, a + sides3, b, b + sides3, a + sides3);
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
          const a = head + 2 + j * 2, b = head + 2 + (j + 1) % dropSides * 2;
          indices.push(a, b, head, a + 1, head + 1, b + 1, a + 1, b + 1, a, b + 1, b, a);
        }
      }
      this.positions = new Float32BufferAttribute(new Float32Array(normals.length), 3);
      this.colors = new Float32BufferAttribute(new Float32Array(normals.length), 3);
      const g = new BufferGeometry();
      g.setAttribute("position", this.positions);
      g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
      g.setAttribute("color", this.colors);
      g.setIndex(indices);
      this.part = scene.clay(g, scene.paint(0.24));
      this.part.name = "Crater deluge";
      parent.add(this.part);
    }
    point(x, y, z, foam) {
      this.positions.setXYZ(this.cursor, x, y, z);
      this.colors.setXYZ(this.cursor++, 8e-3 + 0.94 * foam * foam, 0.426 + 0.725 * foam, 1.36);
    }
    drop(x, y, z, radius, h, foam) {
      this.point(x, y + h, z, 1);
      this.point(x, y - h, z, foam * 0.3);
      for (let j = 0; j < dropSides; j++) {
        const u = dropX[j] * radius, v = dropZ[j] * radius;
        this.point(x + u * 0.73, y + h * 0.37, z + v * 0.73, foam);
        this.point(x + u, y - h * 0.34, z + v, foam * 0.63);
      }
    }
    curtain(t, nozzle) {
      const bottom = clamp((t - start) / fallTime), top = clamp((t - stop) / fallTime);
      for (let i = 0; i < jetRows; i++) {
        const u = bottom - i * (bottom - top) / (jetRows - 1);
        const travel = 0.35 * u + 0.65 * u * u;
        const x = nozzle.x * (1 - u), z = nozzle.z * (1 - u);
        const y = nozzle.y * (1 - travel);
        const age = t - fallTime * u;
        const strength = clamp((age - start) * 14) * clamp((stop - age) * 14);
        const r = (0.294 + 0.26 * u * u) * Math.sqrt(strength);
        for (let j = 0; j < jetSides; j++) {
          const angle = j * 2 * Math.PI / jetSides;
          const wobble = Math.sin(3 * angle + 14 * age) + 0.65 * Math.sin(5 * angle - age * 23);
          const radius = r * (1 + wobble * (0.05 + 0.085 * u));
          const foam = 0.18 + 0.58 * Math.max(0, wobble - 0.44);
          this.point(x + Math.sin(angle) * radius, y, z + Math.cos(angle) * radius, foam);
        }
      }
    }
    crown(t) {
      const strength = clamp((t - impact) * 9) * clamp((cutoff + 0.15 - t) * 6);
      for (let i = 0; i < lipRows; i++) {
        for (let j = 0; j < lipSides; j++) {
          const angle = j * 2 * Math.PI / lipSides;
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
    update(t, nozzle, target) {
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
  };

  // src/lte/eventClass/volcano-evacuation/Airlift.ts
  var Airlift = class {
    constructor(scene, x, z) {
      this.scene = scene;
      this.root.name = "Airlift";
      this.root.visible = false;
      this.root.rotation.y = Math.atan2(scene.approachAxis.x, scene.approachAxis.z);
      this.setOrigin(x, z);
      scene.root.add(this.root);
      this.hull = tanker().part(scene);
      this.hull.name = "Rescue helicopter";
      this.rotor = rotor(false).part(scene);
      this.rotor.position.y = 1.185;
      this.tail = rotor(true).part(scene);
      this.tail.position.set(2.844, 0.641, 0.164);
      this.tail.scale.set(0.179, 0.426, 0.224);
      this.hull.add(this.rotor, this.tail);
      this.root.add(this.hull);
      this.water = new AirliftWater(scene, this.root);
      this.mist = new AirliftMist(scene, this.root);
    }
    scene;
    root = new Group();
    hull;
    rotor;
    tail;
    water;
    mist;
    outlet = new Vector3();
    impact = new Vector3();
    setOrigin(x, z) {
      this.root.position.set(x, 0, z);
    }
    update(elapsed, crater) {
      this.root.visible = elapsed >= 0 && elapsed < 6;
      if (!this.root.visible) return;
      const t = elapsed;
      const inbound = Math.max(0, 1 - t / 1.52);
      const outbound = Math.max(0, (t - 3.58) / 2.42);
      const distance = inbound ** 2 - outbound ** 2;
      const offscreen = 13 + 1 / this.scene.camera.projectionMatrix.elements[0];
      const brake = Math.exp(-(((t - 1.19) / 0.315) ** 2));
      const climb2 = Math.exp(-(((t - 3.79) / 0.303) ** 2));
      const bob = Math.sin(3.52 * t);
      const { hull } = this;
      hull.position.set(
        0.138 + distance * offscreen + 0.114 * Math.sin(2.48 * t) - 0.15 * brake,
        7.27 + inbound * 1.86 + outbound * 3.25 + 0.086 * bob - 0.22 * brake + 0.096 * climb2,
        -0.21 - 3.81 * inbound ** 2 + 2.94 * outbound ** 2 + 0.083 * Math.cos(2.67 * t)
      );
      hull.rotation.set(
        -0.092 - 0.21 * inbound + 0.46 * outbound + 0.044 * bob,
        0.418 - 0.244 * inbound + 0.17 * outbound + 0.085 * Math.sin(1.87 * t),
        0.248 * inbound - 0.198 * brake - 0.107 * climb2 + 0.211 * outbound + 0.036 * Math.cos(3.39 * t),
        "YXZ"
      );
      this.rotor.rotation.y = 22.8 * t;
      this.tail.rotation.set(Math.PI / 2, -52 * t, 0);
      hull.updateMatrix();
      this.rotor.updateMatrix();
      this.root.worldToLocal(this.impact.copy(crater));
      this.outlet.set(0, -0.841, 0).applyMatrix4(hull.matrix).sub(this.impact);
      this.water.update(t, this.outlet, this.impact);
      this.mist.update(t, hull, this.rotor);
    }
    dispose() {
      this.root.visible = false;
    }
  };

  // src/lte/eventClass/volcano-evacuation/RescueCaption.ts
  function rescueCaption({ layer, gameplay }) {
    let panel;
    let lastLine;
    let lastCount = -1;
    return () => {
      const count = gameplay.state.captured;
      if (!panel?.parent) panel = layer?.parent?.parent?.getChildByLabel("Package action", true) ?? void 0;
      const line2 = panel?.getChildByLabel("Package action count", true);
      if (line2 && (line2 !== lastLine || count !== lastCount)) {
        lastLine = line2;
        lastCount = count;
        queueMicrotask(() => {
          if (line2.destroyed || !line2.parent) return;
          const bounds = line2.getLocalBounds();
          const scale = Math.min(1, 266 / Math.max(1, bounds.width));
          line2.scale.set(scale);
          line2.x = 170 - (bounds.x + bounds.width * 0.5) * scale;
        });
      }
      return count;
    };
  }

  // src/lte/eventClass/volcano-evacuation/Location.ts
  var volcanoDepth = 0.8;
  var volcanoSide = -6;
  var coneShift = -0.7;

  // src/lte/eventClass/volcano-evacuation/Foothills.ts
  var turn = 2 * Math.PI;
  var vents2 = [
    [-7.14, 2.05, 1.55, -0.33],
    [7.09, 17.23, 3.08, -0.86],
    [-7.71, 22.36, 1.89, 1.41],
    [-5.88, 48.14, 3.06, 0.36]
  ];
  var rocks = [
    [-5.65, 2.84, 0.48],
    [-7.94, 3.78, 0.33],
    [6.89, 6.88, 0.74],
    [4.16, 17.95, 0.5],
    [3.66, 18.56, 0.29],
    [-5.95, 21.75, 0.54],
    [-5.88, 22.58, 0.25],
    [7.48, 20.68, 0.53],
    [-6.83, 28.36, 0.65],
    [-7.73, 28.17, 0.36],
    [7.61, 32.46, 0.74],
    [6.94, 33.15, 0.36],
    [-2.66, 48.04, 0.76],
    [-1.62, 48.51, 0.45]
  ];
  function cone(s, x, z, size, yaw) {
    const profile = [
      [1.04, -0.023, 8411219],
      [0.982, 0.071, 9726306],
      [0.746, 0.39, 11171952],
      [0.556, 0.73, 11436152],
      [0.453, 0.91, 11897473],
      [0.398, 0.963, 12093821],
      [0.343, 0.978, 12290429],
      [0.298, 0.923, 11432546],
      [0.288, 0.877, 16736530],
      [0.154, 0.886, 16740366],
      [0, 0.891, 16745749]
    ];
    const rows = profile.map(([r, h, c], i) => {
      const row = [];
      const left = yaw + 0.14 * Math.sin(0.94 * i), right = yaw + 1.72 + 0.12 * Math.cos(0.83 * i + 0.5);
      for (const [start2, end, steps] of [
        [left, right, 6],
        [right, left + turn, 16]
      ]) {
        const w = 0.122 + 0.069 * h;
        const add = (a, hot2) => {
          const radius = r * size * (1 + 0.043 * Math.sin(3 * a + 0.2) + 0.031 * Math.cos(5 * a));
          const y = size * (h - 0.042 * (hot2 && i < 8 ? Math.max(0, h) : 0));
          row.push([x + radius * Math.sin(a), y, z + radius * Math.cos(a), hot2 ? 16738320 : c, hot2 || i >= 8 ? 1.24 : 1]);
        };
        add(start2 - w, true);
        add(start2 + w, true);
        for (let j = 0; j <= steps; j++) add(start2 + w + 0.023 + (end - start2 - 2 * w - 0.046) * j / steps, false);
      }
      return row;
    });
    s.strip(rows, true);
  }
  function basalt(s, x, y, z, r, h, color) {
    s.strip(
      [
        [1.01, -0.12, 0.63],
        [1, 0.16, 0.78],
        [0.87, 0.58, 0.94],
        [0.6, 0.9, 1],
        [0.36, 1, 1.05],
        [0, 1.02, 1.05]
      ].map(
        ([w, t, k]) => Array.from({ length: 11 }, (_, j) => {
          const a = j * turn / 11;
          const radius = r * w * (1 + 0.088 * Math.sin(3 * a + x) + 0.077 * Math.cos(2 * a + z));
          return [x + radius * Math.sin(a) + r * t * 0.08, y + h * t, z + 0.84 * radius * Math.cos(a), color, k];
        })
      ),
      true
    );
  }
  function foothills(s) {
    for (const [x, z, r, yaw] of vents2) cone(s, x, z, r, yaw);
    for (const [x, z, r] of rocks) basalt(s, x, 0, z, r, r * 0.91, 11635330);
  }
  function contacts() {
    const w = 240, h = 560, pixels = new Uint8Array(w * h * 4).fill(255);
    for (const [x, z, r] of [...vents2, ...rocks]) {
      const cx = (x + 12) * 10, cz = (z + 3) * 10;
      const radius = 10 * r;
      const pad = Math.ceil(radius * 1.56 + 2);
      for (let j = Math.max(0, Math.floor(cz) - pad); j <= Math.min(h - 1, cz + pad); j++)
        for (let i = Math.max(0, Math.floor(cx) - pad); i <= Math.min(w - 1, cx + pad); i++) {
          const u = i + 0.5 - cx, v = j + 0.5 - cz;
          const d = Math.hypot(u, v);
          const shadow2 = Math.hypot(u - radius * 0.22, v - radius * 0.09);
          const shade = Math.min(1, Math.max(0, (d - 0.73 * radius) / (0.54 * radius + 1.3)));
          const shade2 = Math.min(1, Math.max(0, (shadow2 - 0.81 * radius) / (0.55 * radius + 2)));
          pixels[4 * (w * j + i)] *= 0.46 + 0.33 * shade + 0.21 * shade2;
        }
    }
    const map = new DataTexture(pixels, w, h);
    map.magFilter = map.minFilter = LinearFilter;
    map.needsUpdate = true;
    return map;
  }

  // event-host:three/addons/loaders/GLTFLoader.js
  var { GLTFLoader } = host["three/addons/loaders/GLTFLoader.js"];

  // src/lte/eventClass/volcano-evacuation/Model.ts
  async function loadModel(bytes) {
    const file = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, "");
    file.scene.updateMatrixWorld(true);
    const find = (name) => {
      const node = file.scene.getObjectByName(name);
      if (!node) throw Error("Missing model node " + name);
      return node;
    };
    return {
      shapes(name, light2 = 1, placement) {
        const mesh = find(name);
        if (!(mesh instanceof Mesh) || !mesh.geometry.getAttribute("color")) throw Error("Missing coloured mesh " + name);
        const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        if (placement) g.applyMatrix4(placement);
        const shapes = new Shapes().model(g, light2);
        g.dispose();
        return shapes;
      },
      node: find,
      dispose() {
        file.scene.traverse((node) => {
          if (!(node instanceof Mesh)) return;
          node.geometry.dispose();
          for (const m of Array.isArray(node.material) ? node.material : [node.material]) m.dispose();
        });
      }
    };
  }

  // src/lte/eventClass/volcano-evacuation/LavaRiver.ts
  var crossings = [
    { depth: 11.58, side: -0.06, width: 4.16, length: 5.55, yaw: -0.137, end: -12.25, slot: 1, margin: 1.76 },
    { depth: 41.19, side: 1.98, width: 3.61, length: 5.43, yaw: 0.17, end: 9.625, slot: 4, margin: 2.16 }
  ];
  var halfSpan = 14;
  var samples = 65;
  var bed = -0.56;
  var range = 5;
  function channels(slots) {
    return crossings.map(({ slot, depth, end, margin }, index) => {
      const stop2 = slots[slot];
      const slope = Math.tan(stop2.yaw * Math.PI / 180);
      return (x) => {
        const tip = clamp(1 + (x - end) * Math.sign(end) / 2.1);
        const width = (1.71 + 0.184 * Math.sin(x * 1.05 + (index ? 2 : 0.4))) * Math.sqrt(1 - tip * tip);
        const bend = index ? 2.56 * ease((0.85 - x) / 3.36) - 1.81 * ease((x - 4) / 4.3) : -1.29 * ease((-x - 4) / 6);
        const center = bend + 0.4 * Math.sin(x * 0.72) + 0.16 * Math.cos(x * 1.58);
        const limit = stop2.depth - slope * (x - stop2.side) - margin - depth;
        return [Math.min(center, limit - width), width];
      };
    });
  }
  function riverbed(terrain, lava, channel) {
    const data = new Uint8Array(samples * 4);
    for (const [index, crossing] of crossings.entries()) {
      const rows = [], flow = [];
      for (let i = 0; i < samples; i++) {
        const x = halfSpan * (2 * i / (samples - 1) - 1);
        const [center, width] = channel[index](x);
        const edge = (offset, k) => {
          const byte = Math.round(clamp((offset + range) / (2 * range)) * 255);
          data[4 * i + 2 * index + k] = byte;
          return crossing.depth + byte * (2 * range / 255) - range;
        };
        const a = edge(center - width, 0), b = edge(center + width, 1);
        if (a === b && Math.abs(x) > Math.abs(crossing.end)) continue;
        const lip = Math.min(1, b - a);
        const shade = 1 - 0.33 * ease((crossing.width * 0.5 + 0.68 - Math.abs(x - crossing.side)) / 0.88);
        rows.push([
          [x, -0.012, a - 0.09, 12688530],
          [x, 1e-3, a - 0.012 * lip, 12556432],
          [x, -0.096, a + 0.114 * lip, 11174524],
          [x, bed - 0.12, a + 0.186 * lip, 8409678],
          [x, bed - 0.12, b - 0.186 * lip, 8409678],
          [x, -0.096, b - 0.114 * lip, 11174524],
          [x, 1e-3, b + 0.012 * lip, 12556432],
          [x, -0.012, b + 0.09, 12688530]
        ]);
        flow.push([
          [x, bed, a + 0.08 * lip, 16271366, 1.17 * shade],
          [x, bed, a + 0.479 * lip, 16738819, 1.31 * shade],
          [x, bed, b - 0.425 * lip, 16742662, 1.27 * shade],
          [x, bed, b - 0.08 * lip, 16141062, 1.16 * shade]
        ]);
      }
      const extend = (row, x) => row.map(([, ...rest]) => [x, ...rest]);
      for (const [model, strip] of [
        [terrain, rows],
        [lava, flow]
      ])
        model.strip(index === 0 ? [...strip, extend(strip[strip.length - 1], 256)] : [extend(strip[0], -256), ...strip]);
      const crusts = index === 0 ? [
        [-10.2, 0.37, 0.67],
        [-7.83, -0.45, 0.34],
        [-6.41, -0.18, 0.77],
        [-3.77, 0.55, 0.47],
        [3.45, -0.42, 0.62],
        [4.68, 0.08, 0.28],
        [7.72, 0.15, 0.32],
        [9.32, -0.3, 0.76]
      ] : [
        [-9.56, 0.24, 0.81],
        [-8.6, -0.32, 0.34],
        [-6.26, 0.49, 0.54],
        [-3.19, -0.41, 0.31],
        [-1.78, -0.16, 0.71],
        [5.05, 0.39, 0.67],
        [6.42, -0.26, 0.3]
      ];
      for (const [x, offset, r] of crusts) {
        const [center] = channel[index](x);
        basalt(terrain, x, bed - 0.012, crossing.depth + center + offset, r, 0.106, 9856606);
      }
    }
    const banks = new DataTexture(data, samples, 1);
    banks.minFilter = banks.magFilter = LinearFilter;
    banks.needsUpdate = true;
    return banks;
  }
  function outsideRiver(banks, across, depth) {
    const u = across.mul((samples - 1) / (2 * halfSpan * samples)).add(0.5);
    const banksAt = TSL.texture(banks, TSL.vec2(u, 0.5)).mul(2 * range).sub(range);
    const near = depth.sub(crossings[0].depth), far = depth.sub(crossings[1].depth);
    return near.lessThanEqual(banksAt.r).or(near.greaterThanEqual(banksAt.g)).and(far.lessThanEqual(banksAt.b).or(far.greaterThanEqual(banksAt.a)));
  }
  var authored = { width: 4.16, length: 5.55 };
  async function bridges(scene, parent, bytes, open) {
    const model = await loadModel(bytes);
    try {
      if (!open()) return;
      for (const { depth, side, width, length, yaw } of crossings) {
        const placement = new Matrix4().makeRotationY(yaw).setPosition(side, 0, depth).multiply(new Matrix4().makeScale(width / authored.width, 1, length / authored.length));
        parent.add(model.shapes("Bridge", 1, placement).part(scene, false));
      }
    } finally {
      model.dispose();
    }
  }
  function steppingStones(scene, parent, channel) {
    const shelves = [
      { crossing: 0, centers: [-6.88, -4.83, -2.91], loads: [[1, 1]] },
      { crossing: 0, centers: [-8.7], loads: [[1, 28]] },
      { crossing: 0, centers: [2.87], loads: [[2, 1]] },
      {
        crossing: 0,
        centers: [4.78],
        loads: [
          [2, 88],
          [4, 1]
        ]
      },
      {
        crossing: 0,
        centers: [6.43],
        loads: [
          [2, 150],
          [4, 185]
        ]
      },
      { crossing: 1, centers: [-0.51, 4.63, 6.54, 8.35], loads: [[4, 1]] },
      {
        crossing: 1,
        centers: [-7.65, -5.9, -4.15, -2.4],
        loads: [
          [3, 136],
          [4, 186]
        ]
      }
    ].map(({ crossing, centers, loads }) => {
      const plate = new Shapes();
      for (const x of centers) {
        const [offset] = channel[crossing](x);
        const z = crossings[crossing].depth + offset;
        const edge = Array.from({ length: 14 }, (_, j) => {
          const a = j * Math.PI / 7;
          const rim2 = 1 + 0.065 * Math.sin(3 * a + x) + 0.032 * Math.cos(5 * a);
          const curve = (v) => rim2 * Math.sign(v) * Math.abs(v) ** 0.76;
          return [1.11 * curve(Math.cos(a)), -2.63 * curve(Math.sin(a))];
        });
        plate.strip(
          [
            [1, -0.03, 7819337],
            [0.983, 0.31, 6637641],
            [0.94, 0.387, 6505290],
            [0, 0.39, 6505290]
          ].map(([w, h, c]) => edge.map(([u, v]) => [x + u * w, h, z + v * w, c])),
          true
        );
        for (let j = 0; j < 6; j++) {
          const near = j < 3;
          const u = near ? -0.49 : 0.49;
          const v = (j % 3 - 1) * 1.57 + (near ? 0.18 : -0.18);
          const seed = x * 4.73 + j * 2.38;
          const tint = [10056550, 11569528, 9661542, 10779762][(Math.round(Math.abs(x * 7)) + j) % 4];
          const rim2 = Array.from({ length: 9 }, (_, k) => {
            const a = k * Math.PI * 2 / 9 + 0.18 * Math.sin(seed);
            const f = (t) => Math.sign(t) * Math.abs(t) ** 0.61 * (1 + 0.09 * Math.sin(3 * a + seed));
            return [0.578 * f(Math.cos(a)), -0.96 * f(Math.sin(a))];
          });
          const top = 0.553 - 0.017 * (1 + Math.sin(seed));
          plate.strip(
            [
              [1, 0.23, 0.43],
              [1, top - 0.119, 0.65],
              [0.83, top - 0.022, 0.95],
              [0, top, 1.07]
            ].map(
              ([w, y, k]) => rim2.map(([dx, dz]) => [x + u + dx * w, y, z + v + dz * w + 0.17 * dx * Math.sin(seed), tint, k])
            ),
            true
          );
        }
      }
      const stone = plate.part(scene, false);
      stone.name = "Basalt crossing";
      stone.visible = false;
      stone.matrixAutoUpdate = false;
      parent.add(stone);
      return { loads, stone, start: -1 };
    });
    return (time, stations) => {
      for (const shelf of shelves) {
        let open = false;
        for (const [slot, minimum] of shelf.loads) {
          const station = stations[slot];
          if (station.state !== "locked" && station.walkers >= minimum) open = true;
        }
        const { stone } = shelf;
        if (open !== stone.visible) {
          stone.visible = open;
          shelf.start = open ? time : -1;
        }
        if (shelf.start < 0) continue;
        const rise = ease((time - shelf.start) / 0.97);
        stone.position.y = bed - 0.6 * (1 - rise);
        stone.updateMatrix();
        if (rise === 1) shelf.start = -1;
      }
    };
  }

  // src/lte/eventClass/volcano-evacuation/TrapSites.ts
  var trapRadius = 1.27;
  var sites = Array.from({ length: 6 }, (_, i) => ({
    x: "rockX" + i,
    z: "rockZ" + i,
    total: "rockCount" + i,
    holds: Array.from({ length: 5 }, (_2, j) => "rock" + i + "slot" + j)
  }));
  function restoreSites(s) {
    if (s.site !== void 0) return;
    s.site = 0;
    s.nextSite = 0;
    s.spill = -1;
    for (const site of sites) {
      s[site.total] = 0;
      for (const key of site.holds) s[key] = 0;
    }
    const first = sites[0];
    s[first.x] = s.x;
    s[first.z] = s.z;
    s[first.total] = s.captured;
    first.holds.forEach((key, i) => {
      s[key] = s["hold" + i] ?? 0;
    });
  }
  function standingRoom({ scene, skin }) {
    const { approachAxis: a, gate } = scene;
    const slots = skin.venues[0].presentation.layout.slots;
    const shelter = slots[0];
    const river = channels(slots)[0];
    function onRoad(x, z) {
      const dx = x - gate.offsetX, dz = z - gate.offsetZ;
      const depth = dx * a.x + dz * a.z - gate.radius;
      const side = dx * a.z - dz * a.x;
      if (depth < 1.35 || depth > 13.55 || Math.abs(side) > 7.4) return false;
      if (Math.hypot(side - (volcanoSide + coneShift), depth - volcanoDepth) < 3.75) return false;
      if (Math.hypot(side - shelter.side, depth - shelter.depth) < 2.02) return false;
      return true;
    }
    const spaces = [];
    for (let row = 0; row < 32; row++) {
      for (let col = 0; col < 34; col++) {
        const side = (col - 17 + row % 2 * 0.5) * 0.44 + 0.02 * Math.sin(2 * row + col);
        const depth = 1.4 + row * 0.389 + 0.02 * Math.cos(3 * col - row);
        const [bend, width] = river(side);
        if (Math.abs(depth - crossings[0].depth - bend) < width + 0.28 && Math.abs(side - crossings[0].side) > crossings[0].width * 0.4)
          continue;
        const x = gate.offsetX + side * a.z + (gate.radius + depth) * a.x;
        const z = gate.offsetZ - side * a.x + (gate.radius + depth) * a.z;
        if (onRoad(x, z)) spaces.push({ x, z, free: true });
      }
    }
    return {
      onRoad,
      clear() {
        for (const p of spaces) p.free = true;
      },
      reserve(x, z) {
        for (const p of spaces) if (p.free && (x - p.x) ** 2 + (z - p.z) ** 2 < 0.39 ** 2) p.free = false;
      },
      nearby(x, z) {
        let closest, best = Infinity;
        for (const p of spaces) {
          if (!p.free) continue;
          const d = (x - p.x) ** 2 + (z - p.z) ** 2;
          if (d < best) {
            best = d;
            closest = p;
          }
        }
        return closest;
      }
    };
  }

  // src/lte/eventClass/volcano-evacuation/Encounter.ts
  var sounds = {
    reach: [{ waveform: "triangle", fromHz: 114, toHz: 68, decayMs: 325, gain: 0.052, delayMs: 0, sweep: "growl" }],
    toss: [{ waveform: "sine", fromHz: 243, toHz: 793, decayMs: 325, gain: 0.033, delayMs: 0 }],
    gulp: [
      { waveform: "sine", fromHz: 323, toHz: 77, decayMs: 226, gain: 0.057, delayMs: 0 },
      { waveform: "sine", fromHz: 138, toHz: 261, decayMs: 165, gain: 0.037, delayMs: 109 }
    ],
    water: [
      { waveform: "sine", noise: true, fromHz: 385, toHz: 1390, attackMs: 290, decayMs: 1590, gain: 0.034, delayMs: 0 },
      { waveform: "sine", noise: true, fromHz: 2530, toHz: 790, attackMs: 156, decayMs: 1510, gain: 0.023, delayMs: 549 }
    ],
    tumble: [
      { waveform: "triangle", fromHz: 159, toHz: 46, decayMs: 580, gain: 0.057, delayMs: 0 },
      { waveform: "sine", noise: true, fromHz: 338, toHz: 120, decayMs: 601, gain: 0.048, delayMs: 97 },
      { waveform: "triangle", fromHz: 194, toHz: 67, decayMs: 298, gain: 0.037, delayMs: 416 }
    ],
    rise: [
      {
        waveform: "triangle",
        fromHz: 54,
        toHz: 149,
        attackMs: 530,
        decayMs: 920,
        gain: 0.058,
        delayMs: 0,
        sweep: "growl"
      },
      { waveform: "triangle", fromHz: 208, toHz: 76, decayMs: 465, gain: 0.066, delayMs: 1490 }
    ]
  };
  function validateConfig(value) {
    const data = value;
    if (!Number.isSafeInteger(data?.arrivalsPerGrab) || data.arrivalsPerGrab < 1 || !Number.isFinite(data.restSeconds) || data.restSeconds <= 0 || data.protectionSeconds !== 300)
      throw Error("Volcano needs a positive capture interval, rest time and five minutes of protection");
  }
  var line = "Free {count} passengers. Safe for 5 min.";
  var handful = 3;
  function createEncounter(ctx, frozen, hitTest) {
    const { gameplay, audio, scene, skin } = ctx;
    const tuning = skin.behaviorConfig;
    validateConfig(tuning);
    const config = tuning;
    const s = gameplay.state;
    const { approachAxis: a, gate } = scene;
    const { onRoad } = frozen.road;
    const before = new Array(sites[0].holds.length);
    const target = { x: 0, z: 0 };
    let scanIn = 0;
    const caption = rescueCaption(ctx);
    function offer() {
      gameplay.offer({
        instance: s.round,
        title: "Send the helicopter",
        description: line,
        count: {
          singular: "Free {count} passenger. Safe for 5 min.",
          other: line,
          value: caption,
          color: 12926489,
          bold: true
        },
        videoDismissed: "Finish the video to send the helicopter.",
        useActionArt: true,
        icon: [],
        hitTest
      });
    }
    function resume() {
      if (!s.round) {
        Object.assign(s, {
          round: 1,
          time: 0,
          spill: -1,
          rescue: -1,
          wake: rubble + config.protectionSeconds,
          arrivals: 0,
          quota: 0,
          wait: config.restSeconds,
          captured: 0,
          returned: 0,
          x: 0,
          z: 0
        });
      }
      restoreSites(s);
      gameplay.passengers.onArrival(() => {
        if (s.rescue < 0 && ++s.arrivals >= config.arrivalsPerGrab) {
          s.arrivals = 0;
          s.quota = Math.min(handful, s.quota + 1);
        }
        return null;
      });
      if (s.captured && s.rescue < 0 && !s.pending) offer();
    }
    function aim() {
      const empty = sites.findIndex((site) => !s[site.total]);
      for (let attempt = 0; attempt < 6; attempt++) {
        if (!gameplay.targetWalker(target)) return false;
        if (!onRoad(target.x, target.z)) continue;
        let closest = -1, distance = Infinity;
        for (let i = 0; i < sites.length; i++) {
          const site = sites[i];
          if (!s[site.total]) continue;
          const d = Math.hypot(target.x - s[site.x], target.z - s[site.z]);
          if (d < distance) {
            distance = d;
            closest = i;
          }
        }
        s.site = distance < trapRadius * 0.9 || empty < 0 ? closest : empty;
        s.x = target.x;
        s.z = target.z;
        return true;
      }
      const start2 = Math.floor(Math.random() * sites.length);
      for (let i = 0; i < sites.length; i++) {
        const index = (start2 + i) % sites.length, site = sites[index];
        if (!s[site.total]) continue;
        target.x = s[site.x];
        target.z = s[site.z];
        if (gameplay.targetWalker(target, true) && Math.hypot(target.x - s[site.x], target.z - s[site.z]) < trapRadius) {
          s.site = index;
          s.x = s[site.x];
          s.z = s[site.z];
          return true;
        }
      }
      return false;
    }
    function track(dt) {
      if (s.spill >= spill.open - 0.34) return;
      scanIn -= dt;
      if (scanIn > 0) return;
      scanIn = 0.075;
      target.x = s.x;
      target.z = s.z;
      if (!gameplay.targetWalker(target, true) || !onRoad(target.x, target.z)) return;
      const dx = target.x - s.x, dz = target.z - s.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.22) return;
      const step = Math.min(1, 0.34 / Math.max(1e-3, d));
      s.x += dx * step;
      s.z += dz * step;
    }
    function trap() {
      const site = sites[s.site], holds = site.holds;
      const limit = Math.min(s.quota, handful - s.caught, gameplay.passengers.available - 2);
      if (limit <= 0) return;
      const stations = ctx.read.stations;
      for (let i = 0; i < holds.length; i++) before[i] = stations[i].unpaidWalkers;
      let caught = 0;
      while (caught < limit) {
        target.x = s.x;
        target.z = s.z;
        if (!gameplay.targetWalker(target, true) || Math.hypot(target.x - s.x, target.z - s.z) > trapRadius) break;
        const { x, z } = target;
        if (!gameplay.hitWalkers(x, z, x, z, 0.01, 1)) break;
        frozen.freeze(s.site, x, z);
        caught++;
      }
      if (!caught) return;
      const after = ctx.read.stations;
      for (let i = 0; i < holds.length; i++) s[holds[i]] += before[i] - after[i].unpaidWalkers;
      if (!s[site.total]) {
        s[site.x] = s.x;
        s[site.z] = s.z;
      }
      s[site.total] += caught;
      s.caught += caught;
      const first = !s.captured;
      s.quota -= caught;
      s.captured += caught;
      audio.play(sounds.gulp);
      if (first && !s.pending) offer();
    }
    function erupt(dt) {
      s.wait = Math.max(0, s.wait - dt);
      if (s.wait || !s.quota || gameplay.passengers.available <= 2) return;
      scanIn -= dt;
      if (scanIn > 0) return;
      scanIn = 0.16;
      if (!aim()) return;
      const depth = (s.x - gate.offsetX) * a.x + (s.z - gate.offsetZ) * a.z - gate.radius;
      s.flight = Math.min(spill.open, 0.61 + Math.max(0, depth - 5.8) * 0.16);
      s.spill = 0;
      s.caught = 0;
      audio.play(sounds.reach);
    }
    function flow(dt) {
      const t = s.spill;
      s.spill += t < spill.open ? Math.min(spill.open - t, dt * spill.open / s.flight) : dt;
      if (t < spill.launch && s.spill >= spill.launch) audio.play(sounds.toss);
      if (s.rescue < 0 && s.spill < spill.open) track(dt);
      if (t < spill.open && s.spill >= spill.open) {
        scanIn = 0;
        audio.play(sounds.tumble);
      }
      if (s.rescue < 0 && s.quota && s.caught < handful && s.spill >= spill.open && s.spill < spill.set) {
        scanIn -= dt;
        if (scanIn <= 0) {
          scanIn = 0.1;
          trap();
        }
      }
      if (s.spill >= spill.end + spill.open - s.flight) {
        s.spill = -1;
        s.wait = config.restSeconds;
      }
    }
    function release() {
      const elapsed = s.rescue - rubble;
      const due = 1 + Math.floor(5 * Math.min(1, elapsed) + 18 * Math.max(0, elapsed - 1));
      if (s.returned >= due) return;
      for (let i = 0; i < sites.length && !s[sites[s.nextSite].total]; i++) s.nextSite = (s.nextSite + 1) % sites.length;
      const index = s.nextSite;
      const site = sites[index], holds = site.holds;
      s.nextSite = (s.nextSite + 1) % sites.length;
      const stations = ctx.read.stations;
      for (let slot = 0; slot < holds.length; slot++) {
        const key = holds[slot];
        if (!s[key]) continue;
        const fare = stations[slot].ringsPerWalker;
        const unit = fare.compareToNumber(1) < 0 ? "1" : fare.toIntegerString();
        const pose = frozen.next(index);
        const sent = gameplay.spawnWalkers(slot, 1, unit, pose?.x ?? s[site.x], pose?.z ?? s[site.z]);
        s[key] -= sent;
        s[site.total] -= sent;
        s.captured -= sent;
        s.returned += sent;
        if (sent) frozen.thaw(index);
        break;
      }
    }
    function rescue(dt) {
      const t = s.rescue;
      s.rescue += dt;
      if (t < 1.49 && s.rescue >= 1.49) audio.play(sounds.water);
      if (t < collapse && s.rescue >= collapse && s.captured) audio.play(sounds.tumble);
      if (t < rubble && s.rescue >= rubble && s.captured) audio.cheer();
      if (s.rescue >= rubble && s.captured) {
        release();
        if (s.captured) s.wake = Math.max(s.wake, s.rescue + 0.1);
      }
      if (t < s.wake && s.rescue >= s.wake) audio.play(sounds.rise);
      if (s.rescue >= s.wake + reform) {
        for (const site of sites) {
          delete s[site.x];
          delete s[site.z];
        }
        s.rescue = -1;
        s.round++;
        s.wait = config.restSeconds;
      }
    }
    return {
      resume,
      update(seconds) {
        while (seconds > 0) {
          if (s.rescue < 0 && gameplay.takeAction()) {
            s.pending = 1;
            gameplay.offer();
          }
          if (s.pending) {
            s.pending = 0;
            s.rescue = s.arrivals = s.returned = s.quota = 0;
            s.wake = rubble + config.protectionSeconds;
          }
          const dt = Math.min(0.05, seconds);
          s.time += dt;
          if (s.spill >= 0) flow(dt);
          if (s.rescue >= 0) rescue(dt);
          else if (s.spill < 0) erupt(dt);
          seconds -= dt;
        }
      }
    };
  }

  // src/lte/eventClass/volcano-evacuation/Heat.ts
  var sparks = 19;
  var shadow = new Color(2496559);
  var fire = new Color(16732683);
  var gold = new Color(16768062);
  var whiteHot = new Color(16774045);
  var rose = new Color(14049385);
  var plum = new Color(6571111);
  var ash = new Color(8808842);
  var puffs = 7;
  var sides = 11;
  var tau = 2 * Math.PI;
  function smokeShell() {
    const points = [];
    for (const radius of [0, 0.46, 0.76, 0.89, 1]) {
      for (let j = 0; j < (radius ? sides : 1); j++) {
        const a = j * tau / sides;
        const x = Math.cos(a) * radius, y = Math.sin(a) * radius;
        const depth = Math.sqrt(1 - radius * radius);
        const key = Math.max(0, -0.38 * x + 0.72 * y + 0.58 * depth);
        points.push({
          x,
          y,
          depth,
          edge: radius === 1 ? 1 : radius === 0.89 ? 0.56 : 0,
          shade: 0.39 + 0.98 * key + 0.17 * depth,
          rim: Math.max(0, -0.23 * x - 0.94 * y + 0.19 * depth) ** 2
        });
      }
    }
    return points;
  }
  var shell = smokeShell();
  var vertices2 = puffs * 2 * shell.length + (6 + 2 * sparks) * 4;
  var Heat = class {
    constructor(scene) {
      this.scene = scene;
      const g = this.geometry, uv = [], indices = [];
      function spots(count) {
        for (let j = 0; j < count; j++) {
          const i = uv.length / 2;
          uv.push(-1, -1, 1, -1, 1, 1, -1, 1);
          indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
        }
      }
      spots(3);
      for (let i = 0; i < puffs * 2; i++) {
        const center = uv.length / 2;
        for (const pt of shell) uv.push(pt.x * pt.edge, pt.y * pt.edge);
        for (let j = 0; j < sides; j++) {
          let a = center + 1 + j, b = center + 1 + (j + 1) % sides;
          indices.push(center, a, b);
          for (let row = 1; row < 4; row++) {
            indices.push(a, a + sides, b, b, a + sides, b + sides);
            a += sides;
            b += sides;
          }
        }
      }
      spots(3 + 2 * sparks);
      g.setAttribute("position", this.p);
      g.setAttribute("color", this.c);
      g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
      g.setIndex(indices);
      const material = new MeshBasicNodeMaterial({
        side: DoubleSide,
        forceSinglePass: true,
        transparent: true,
        depthWrite: false,
        vertexColors: true
      });
      material.opacityNode = TSL.uv().dot(TSL.uv()).oneMinus().saturate().pow(2);
      material.outputNode = scene.output;
      const mesh = new Mesh(g, material);
      mesh.name = "Crater heat";
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      scene.root.add(mesh);
    }
    scene;
    p = new Float32BufferAttribute(new Float32Array(vertices2 * 3), 3);
    c = new Float32BufferAttribute(new Float32Array(vertices2 * 4), 4);
    right = new Vector3();
    up = new Vector3();
    front = new Vector3();
    shadowOrigin = new Vector3();
    tint = new Color();
    geometry = new BufferGeometry();
    cursor = 0;
    spot(x, y, z, r, tint, alpha, stretch = 1, tilt = 0) {
      const { right, up, p, c } = this;
      for (let j = 0; j < 4; j++) {
        const v = (j < 2 ? -r : r) * stretch;
        const u = (j === 0 || j === 3 ? -r : r) + tilt * v;
        p.setXYZ(this.cursor, x + u * right.x + v * up.x, y + u * right.y + v * up.y, z + u * right.z + v * up.z);
        c.setXYZW(this.cursor++, tint.r, tint.g, tint.b, alpha);
      }
    }
    puff(x, y, z, radius, opacity, bounce) {
      const { right, up, front, tint, p, c } = this;
      for (let i = 0; i < shell.length; i++) {
        const pt = shell[i], u = pt.x * radius, v = pt.y * radius * 0.92, d = pt.depth * radius * 0.57;
        p.setXYZ(
          this.cursor,
          x + u * right.x + v * up.x + d * front.x,
          y + u * right.y + v * up.y + d * front.y,
          z + u * right.z + v * up.z + d * front.z
        );
        const reflected = bounce * pt.rim;
        c.setXYZW(
          this.cursor++,
          tint.r * pt.shade + reflected,
          tint.g * pt.shade + 0.29 * reflected,
          tint.b * pt.shade + 0.035 * reflected,
          opacity
        );
      }
    }
    plume(crater, time, heat) {
      const { right, tint } = this;
      const clock = time * 3.13;
      for (let i = puffs - 1; i >= 0; i--) {
        const age = (i + clock % 1) / puffs;
        const turn2 = (Math.floor(clock) - i) * 2.4 + age * 4.8;
        const drift = 0.21 + 2.61 * age + 0.18 * Math.sin(3.63 * age) + 0.093 * Math.sin(turn2);
        const rise = 0.09 + 2.16 * age + 0.11 * Math.cos(turn2);
        const back = 0.12 + 0.52 * age;
        const x = crater.x - right.x * drift + right.z * back;
        const y = crater.y + rise;
        const z = crater.z - right.z * drift - right.x * back;
        const size = (0.262 + 0.57 * age) * (1 + 0.116 * Math.cos(turn2));
        const alpha = heat * ease(age * 10) * (1 - ease((age - 0.62) / 0.38));
        const lowerLight = 2.3 * (1 - age) ** 2 + 0.23;
        tint.copy(fire).lerp(rose, ease(age * 2.89)).lerp(plum, ease((age - 0.21) / 0.41)).lerp(ash, ease((age - 0.66) / 0.34));
        this.puff(x, y, z, size, alpha * 0.93, lowerLight);
        const roll = 0.78 * size * Math.cos(turn2), lift = 0.72 * size * Math.sin(turn2);
        this.puff(x + right.x * roll, y + lift, z + right.z * roll, size * 0.62, alpha * 0.78, lowerLight);
      }
    }
    update(origin, crater, time, heat) {
      if (heat <= 0 && this.geometry.drawRange.count === 12 && this.shadowOrigin.equals(origin)) return;
      this.shadowOrigin.copy(origin);
      this.cursor = 0;
      this.right.set(1, 0, 0);
      this.up.set(0, 0, 0.79);
      this.spot(origin.x, 0.061, origin.z, 3.28, shadow, 0.66);
      this.spot(origin.x, 0.063, origin.z, 2.36, shadow, 0.74);
      this.geometry.setDrawRange(0, heat > 0 ? this.geometry.index.count : 12);
      if (heat > 0) {
        const pulse = 0.95 + 0.071 * Math.sin(4.4 * time) + 0.054 * Math.sin(7.1 * time);
        this.spot(origin.x, 0.064, origin.z, 2.82, fire, 0.32 * heat * pulse);
        const { x, y, z } = crater;
        this.right.setFromMatrixColumn(this.scene.camera.matrixWorld, 0);
        this.up.setFromMatrixColumn(this.scene.camera.matrixWorld, 1);
        this.front.setFromMatrixColumn(this.scene.camera.matrixWorld, 2);
        this.plume(crater, time, heat);
        this.spot(x, y + 0.18, z, 1.74 * pulse, fire, 0.54 * heat);
        this.spot(x, y + 0.105, z, 1.12, gold, 0.69 * heat, 0.82);
        this.spot(x, y + 0.116, z, 0.702 * pulse, whiteHot, 0.72 * heat, 0.69);
        for (let i = 0; i < sparks; i++) {
          const t = (time * (0.54 + 0.073 * (i % 7)) + i * 0.673) % 1;
          const a = i * 2.4 + t * 0.83, u = Math.sin(t * Math.PI);
          const width = 0.052 + 0.018 * (i % 3);
          const drift = 0.654 * t * t;
          const px = x + Math.cos(a) * (0.43 + t * 0.94) - drift * this.right.x;
          const py = y + (2.37 + 0.37 * (i % 5)) * t - 1.76 * t * t;
          const pz = z + Math.sin(a) * (0.31 + t * 0.51) - drift * this.right.z;
          this.spot(px, py, pz, width * 3.46, fire, heat * u * 0.57);
          this.spot(px, py, pz, width, i % 3 ? gold : whiteHot, heat * u * 1.39, 1.73, Math.cos(a) * 0.39 - 0.18);
        }
      }
      this.p.needsUpdate = this.c.needsUpdate = true;
    }
  };

  // src/lte/eventClass/volcano-evacuation/Monster.ts
  function volcanoOrigin(scene, out) {
    const { gate, approachAxis: a } = scene;
    const depth = gate.radius + volcanoDepth, side = volcanoSide;
    return out.set(gate.offsetX + a.x * depth + a.z * side, 0, gate.offsetZ + a.z * depth - a.x * side);
  }
  var pieces = [
    ["Cone", 1],
    ["Lava", 1.3],
    ["Eyes", 1.35]
  ];
  var tau2 = Math.PI * 2;
  function wedge(i) {
    const a = i * tau2 / 3 + 0.5;
    return new Shapes().oval(7099984, 0, 0, 0, 0.74, 0.27, 0.64, 12).oval(9073256, 0.08 * Math.cos(a), 0.15, -0.08 * Math.sin(a), 0.44, 0.15, 0.38, 10);
  }
  var Monster = class {
    constructor(scene) {
      this.scene = scene;
      const { root, body } = this;
      root.name = "Volcano";
      root.rotation.y = Math.atan2(scene.approachAxis.x, scene.approachAxis.z);
      volcanoOrigin(scene, root.position);
      scene.root.add(root);
      root.add(body);
      body.position.x = coneShift;
      this.glow = new Heat(scene);
      this.plug = Array.from({ length: 3 }, (_, i) => {
        const a = i * tau2 / 3 + 0.5;
        const part = wedge(i).part(scene);
        part.name = "Crater plug";
        part.visible = false;
        body.add(part);
        return { part, x: 0.42 * Math.cos(a), z: -0.42 * Math.sin(a), spin: i - 1 };
      });
    }
    scene;
    root = new Group();
    body = new Group();
    loaded = false;
    disposed = false;
    glow;
    plug;
    lava;
    crater = new Vector3();
    craterRest = new Vector3();
    center = new Vector3();
    hit(ray) {
      this.root.updateMatrixWorld();
      this.body.getWorldPosition(this.center);
      this.center.y = 2.9;
      return ray.ray.distanceSqToPoint(this.center) < 3.3 ** 2;
    }
    async attach(bytes) {
      const model = await loadModel(bytes);
      try {
        if (this.disposed) return;
        for (const [name, light2] of pieces) {
          const part = model.shapes(name, light2).part(this.scene, false);
          if (name === "Lava") this.lava = part;
          this.body.add(part);
        }
        this.craterRest.copy(model.node("Crater").position);
        this.loaded = true;
      } finally {
        model.dispose();
      }
    }
    dispose() {
      this.disposed = true;
    }
    pose(s) {
      const { time, rescue, spill: t } = s;
      const { root, body } = this;
      if (!this.loaded) return;
      volcanoOrigin(this.scene, root.position);
      const plugged = rescue >= 0;
      const reopening = plugged && rescue >= s.wake;
      const age = rescue - s.wake;
      const set = !plugged ? 0 : reopening ? 1 : ease((rescue - sealing) / (sealed - sealing));
      const pop = reopening ? ease((age - 0.75) / 0.95) : 0;
      const quake = reopening ? windowed(age, 0, 0.45, 0.6, 0.9) : 0;
      const rumble = t >= 0 ? windowed(t, 0, 0.12, 0.45, 0.8) : 0;
      const heat = !plugged ? 1 : reopening ? ease((age - 0.9) / (reform - 0.9)) : 1 - ease((rescue - 2) / 1.57);
      const jolt = 0.045 * (quake + 0.7 * rumble) * Math.sin(time * 41);
      const windup = windowed(t, 0, 0.32, 0.32, spill.launch);
      const thrust = windowed(t, 0.34, spill.launch, spill.launch + 0.035, 0.89);
      const stretch = 0.093 * thrust - 0.062 * windup;
      body.scale.set(1 - stretch * 0.48, 1 + stretch, 1 - stretch * 0.48);
      body.position.set(coneShift + jolt, 0, 0.6 * jolt);
      for (const { part, x, z, spin } of this.plug) {
        part.visible = set > 0 && pop < 1;
        if (!part.visible) continue;
        const shrink = 1 - ease((pop - 0.6) / 0.4);
        const size = (0.45 + 0.55 * set) * shrink;
        part.position.set(
          x * (1 + 3.4 * pop) + 0.03 * quake * Math.sin(time * 37 + spin),
          this.craterRest.y + 0.16 - 0.55 * (1 - set) + 1.6 * Math.sin(Math.PI * pop) - 1.9 * pop * pop,
          z * (1 + 3.4 * pop)
        );
        part.rotation.set(1.3 * spin * pop, 0, -1.8 * pop * Math.sign(x || 1));
        part.scale.set(size, size, size);
      }
      const chill = !plugged ? 0 : reopening ? 1 - ease((age - 0.9) / (reform - 0.9)) : set;
      this.lava?.paint.color.setRGB(1 - 0.7 * chill, 1 - 0.77 * chill, 1 - 0.79 * chill);
      root.updateMatrixWorld();
      body.localToWorld(this.crater.copy(this.craterRest));
      this.glow.update(root.position, this.crater, time, heat * (1 + 0.35 * rumble));
    }
  };

  // src/lte/eventClass/volcano-evacuation/Plain.ts
  var Plain = class {
    constructor(ctx) {
      this.ctx = ctx;
      const { scene, skin } = ctx;
      const channel = channels(skin.venues[0].presentation.layout.slots);
      const floor = scene.root.parent.getObjectByName("Plaza floor");
      if (!(floor instanceof Mesh && floor.material instanceof MeshBasicNodeMaterial)) throw Error("Missing plaza floor");
      const clay = scene.root.parent.children.find(
        (node) => node instanceof Mesh && node.material instanceof MeshPhysicalNodeMaterial && node.geometry.hasAttribute("part")
      );
      if (!clay) throw Error("Missing plaza clay batch");
      const a = scene.approachAxis;
      scene.root.add(this.root);
      this.root.name = "Caldera";
      this.root.rotation.y = Math.atan2(a.x, a.z);
      const landscape = new Shapes();
      const melt = new Shapes();
      const banks = riverbed(landscape, melt, channel);
      this.lava = melt.part(scene, false);
      this.root.add(this.lava);
      this.shelves = steppingStones(scene, this.root, channel);
      foothills(landscape);
      const terrain = landscape.part(scene, false);
      this.root.add(terrain);
      this.ready = bridges(scene, this.root, ctx.asset("bridge"), () => !this.disposed);
      const surface = floor.material, previous = surface.colorNode, mask = surface.maskNode;
      const hub = TSL.uniform(this.hub);
      const local = TSL.positionWorld.xz.sub(hub.xz);
      const across = local.dot(TSL.vec2(a.z, -a.x));
      const depth = local.dot(TSL.vec2(a.x, a.z)).sub(hub.y);
      const shade = contacts();
      const uv = TSL.vec2(across.add(12).div(24), depth.add(3).div(56));
      const shadow2 = TSL.texture(shade, uv).r;
      surface.colorNode = TSL.materialColor.rgb.mul(shadow2);
      surface.maskNode = outsideRiver(banks, across, depth);
      surface.needsUpdate = true;
      const clayOrder = clay.renderOrder;
      const floorOrder = floor.renderOrder;
      clay.renderOrder = 0.5;
      floor.renderOrder = 0.75;
      this.restore = () => {
        clay.renderOrder = clayOrder;
        floor.renderOrder = floorOrder;
        surface.colorNode = previous;
        surface.maskNode = mask;
        surface.needsUpdate = true;
        banks.dispose();
        shade.dispose();
      };
      this.update(0);
    }
    ctx;
    root = new Group();
    hub = new Vector3();
    shelves;
    lava;
    restore;
    disposed = false;
    ready;
    update(time) {
      const { gate, approachAxis: a } = this.ctx.scene;
      const { offsetX, offsetZ, radius } = gate;
      this.hub.set(offsetX, radius, offsetZ);
      this.root.position.set(offsetX + radius * a.x, 0, offsetZ + radius * a.z);
      this.shelves(time, this.ctx.read.stations);
      this.lava.paint.color.setRGB(1, 0.96 + 0.05 * Math.sin(time * 1.51), 1);
      this.lava.position.y = 0.018 * Math.sin(time * 0.88);
    }
    dispose() {
      this.disposed = true;
      this.restore();
    }
  };

  // src/lte/eventClass/volcano-evacuation/StationAO.json
  var StationAO_default = {
    shelterExit: "JBJBBJBKBBGGBBBBJKBBBBBBKKBBKLBBEEEFBBBBIIIIBBBBKJKJKKKKBBJJBBJJKLBBBBFFLLBBLLBBHHIHBBBBJJJJBBBBKKKKKKKKBBKKBBJJKLBBBBJJMMBBMMBBJIJJBBBBJJJJBBBBKKKKKKKKBBKLBBHHKLBBBBKJLLBBLLBBJJJJBBBBJJJJBBBBKKJJKKJJBBKLBBDDJJBBBBJILLBBLLBBJJJJBBBBIHIHBBBBJJEEJIEDBBJKBBBBEEBBBBEDKKBBKKBBIIIIBBBBDDDDBBBBBFBfFBeBBBBBBBooBBBBBBddBCBBBBBBCCBBBBBBBBBBBBBBCXDYZCZDXXBBEEYYKKKKooooBBonBBnoBBBBooooBBooBBedBBiBBBBjBBBBaaBBBBooBBBBBBMoBBooBBBB]BooBBbBBBooBmBloBooBBBB\\BBBBB[BBBBBX[YBBBBoDLEMh]BBDKooEBBBaUkmBBooBKBHXVXWBLULBBWWBRB``BbBBBBBBBSTBBBBikiiBfBinnooJLJBYBVSVB[BOQSSjBBBBlBBBBBBBBBBBBBBBBBBjBjBBlBkooedFFBBRQQQBBBBnoklooooBBBBVNe^``UUoooooonnoooollkkUS``cc^_oooommBBmmBBooooBBBBddBBnnBBLBBBBNBBBBHGBBBBNNBBBBBBjlTUlkUTPOQQBBBBRQEEOODCBhBhooooSPUBYBWT\\B\\BWVWWBhBhooooQOSBUBTQ[B\\BVVVVBfBgooooQOQBTBTPZB[BTUUV[XLBBBBB^c^bBBDEPTHJQNBB[ZLBBBBB^b^bBBDEQTIJTQIG\\[KKBBBB^c_bBBDERUKLTQJHILOOKEBBE___^_aegcjjijikllk``_``cfhchhghiklnkooooooooooooooooooBBooBBoMBBBBB_ooBBB`BBooBooomBlBBBBBB\\BBBBB\\BBBBBBoB[WBYKDME]hBBKDooBEBBBBooUamjLBHBUXWXKBLVBBWWB`BbSB`BBBBBBBSTBBBBlijinnoofBiBKJBKB[SVBWB\\QOSSkBBBBkBBBBBBBBBBBBBBBBBBlBkBBjBjoocdFFBBQRQRBBBBooooonljBBBBMW_f``TUooooooooonnnllkkRV^acc^_oooommBBmmBBooooBBBBddBBnnBBLBBBBNBBBBHGBBBBNNBBBBBBkmTVkjUTOQPRBBBBRREEOODCoooogBgBOTBTBZSXB\\B]WVWWoooogBgBNSBTBWPUB[B\\VUVVoooofBgBNPBQBWPTBZB[VTVUBBBBY[BLb_b^BBEDRQIGOQBBBBBB[[BLb^b^BBEDSQJHQTGIBBBB\\\\MKb^b^BBEDURLJRUHJICBBFKPOL_bgfa_^^^jlmmjjjii`chfb`__`ijmmkigghooooooooooooooooookkgBBBBBBBBBBfjkonnmmlkjkjkknnoooooooonnnnooooooooooooonnoooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooonnnnooonnnoooBBBBBBBBBBBBBBBBUQUQPTQUQRVVVVQRooooee^^XTYSSYTYZZbbbbYYoooo``YYTBXBBUBXBBTT[\\BBjiooBBBBRNXOLSPUJHVNX\\RSkknoBBBBRNXOLTKRJHVNX\\QSkknoBBBBRNXOLTKRJHVNX\\QSkknoBBBBRNXOLTKRJHVNX\\QSkknoBBBBRNXOLTKRJHVNX\\QSkknoBBBBQNXOLTKRJHVNX\\QSkknoBBBBVOXQLTKRJHTNX\\QSkknoBBBBBlBk_X^UnoooBi\\kZBTBlnmmW^T]lBkBooooiBk\\BXBUnmnlBnBnighfooooinknaBaBoooogigioBmBooooninkBbB`oooo",
    busStop: "\\]oo\\]ooXWVUoooooooooooooooooooommaabbbboooooooooooooooo_`efBBJHooggefbbBBBEBBooBBBBooooBB`BBBB[BBooBBEBBBBBooooBBBaBB\\BBBBBoooooooomlBBooooooBBBBBBoooodZBBnnonBBg`ooooBBBBBBBBoooolnBBooooooBBBBBBBBBBZZBBnmnnBB``ooooBBBBBBBBoooonnBBooooooBBBBBBBBBBZZBBmmnnBB``ooooBBBBBBBBoooonnBBooooooBBBBBBBBBBZZBBmmnnBB``ooooBBBBBBBBoooonmBBooooooBBBBBBBBBBZZBBmmnnBB``ooooBBBBBBBBoooommBBooooooBBBBBBBBBBZZBBmmnnBB`aooooooooBBBBoooommBBooooooBBooooBBBBZeBBmnnnBBagooooBBooBBooBBBBooooBBooBBoooooooooooooomllnooooooooYBYBBWBWBBXWVVBBooooBBBBXBXBBXBWBBYXTTBBooooBBBB",
    evacuationBus: "nnoonnooomRXflnnlfXRkoomBBnonkBBBmoomBBBmookBOjoomBBBmoomBBBooooBBnooojlnoBBonmjonnoBBooonmmnoBBoonmonooonooonnnnomnooononnooooonnnnnoonooonljnoooonimooooooooonicloooolcfnnnonoooonh^kooool^gooooooooonB\\mooonn\\BnoooooooonBBmnooolBBnoooooooonBBnnooonBBnoooooooonoooooooooooooooooooooooooooooooooooooooooooooooooonooooooooonnoooooonnlmnnnnnnnlBBBBBBBBBBffffffffffgggggggggggghlnldnnkaJVa\\``WiooooneN^XBBgnoooonhonnjhnooooooooonioooooooooomjonoooooooommooooooooooooonooooooooooooooooonnnnnnnnnnnnooomenoocnooba`WiooojZbc]YBBgnoomc][onnjhnooonnoooooloooooooooonlonooooooooomooooooooooooonoooooooooooooooooBW[a[EBB]\\BBB[B\\bJBBoodBBUBWYBBBUTBBBBBBBBBBoo_BOf\\hWBXBX\\B[BocoBgBSooooBc]fVBBB\\eBBB[B\\]BBBoodBBMBZUBBBTSBBBBBBBBBBno_BCj]kWBXBY^BVBodoBaBSooooPRWPEQBUOOCCVVBMeeooninPPRWPQQOWOOCCWWPPeeooooooQQWPQQPWOOCCWWOOeeooooooPEUBQQOWOOCCUTLDeeoolocnBjDNGQBU\\eBBQQBK]YhfnelBhjlnlmnmmmjinlkmnmmnmmnkjooooomllnlmnmmmmlnmmmnmmnmmmmmooooomllnlkkjklmlnmmmnmmllkmmmoooooKTY[PQPKRRPPP[V^onlhooooIRWYQQRORRPOR\\Y_omlhooooBBBBQQRORBPBNBTBlBcBBoBkoono[BZBejSfH\\`e_UdIooooBoBoBcBdBBOGYTBB]V_XBBBBLLLLLLLLfjDoodWfegBlmfVeEEEEEEEEKKKKKKKKoi]i^Cnook[f[BmoEEEEEEEEbc\\]dc_]kkhiBBBBRUKOiiccggggggggggggnncmnlh`UJckongY``\\LhoooooiBBW]enoooonjinnooooooongmoooooooonnimoooooonoonmnoooooooooooooooooooooooooooooooonnnnnnnnnnnnondnooooomeoongY`abbaXkoooiBBX\\\\^bmoonjinnnoooooonmnoooooooonnmnoooooonoonnnooooooooooooooooooooooooooooooooWBbZEZBBBB[[B[B\\ooBcKbBBUBWBBXBBBBTTBBBBooB^BBBBfPg[BWBXB[X\\doBooooogBSBeBf]BWBBBB[eB[B\\ooBcB\\BBLBZBBUBBBBSTBBBBonB^BBBBiDk]BWBYBVX^eoBooooo`BSBQQOWQEUBCCOOBMVWioPoeeooQQOWPQWPCCOOPQWWooooeeooQQOWPRWQCCOOPPWVooooeeooEQBUQRXPCCOOLCUUomndeeoojBNDPFUBBB\\eBLRQenBmY]fhmmmmlkijkmlmommmnmllklnlmooooommmmmlnllmlmommmnmmnmmmlmoooookklmmlnllmjjomkmnmmnmlmkjoooooRN[XOQMPPQQQW`Q[oooonoilQKYVOSPTPQQQYaS\\oooonoilBBBBPSPUQBPBTBOBnBkBBlBcooomB\\BZRffk_eH[ooooT]IcoBoBcBcBOGBBBBYTBBBBV]X^KKKKKKKKfWeonCjfeUfmkBgeEEEEEEEEKKKKKKKKonD^i]koonB[g[joEEEEEEEEbb]\\de\\^gjklBBBBiiddUSOKooiijihhRZRYBBBBHYFQYGRFoooo]]KMNbNbooooBlgnlBmgooooggllB^B^F\\F\\JYKXYJYK\\\\NN^]JKeBcBggghcbBBbbBBBBBBBBBBNOBBncGHfmnmklmmnmegnooooooonnnnnnoooooo]]RS^^RSooooFFFFmmmmmmmmUUPPWWRRooooQQQQVVPQWUQQBBBBBBBBBBBBnj_blmniY\\knoomooooonnoooooooooooooo^^RS^^RSooooGGGGnnmmnnnnWWRRWWRRooooSSSSVWPQWVRQBBMNBBBBBBBBmkiklmmcFHfloooooonl`emooooooonnnnnn]_RS[[RSooooDDDDllllmmmmWWSSRRONooooNONOVWPQWUQP\\[DDQRMMnonohehe[]BB\\ZBBSSBBRQBBnnnnBBBBYYBBXXBBSSBBQPBBooooBBBBYYBBXXBBSSBBQQBBooooBBBBYYBBXXBBSSBBRRBBooooBBBBYYBBXXBBVVBBRRBBooooBBBBYYBBXXBB",
    left: "oooooooooooooooooooooooooooooooo`aBBooooBBBBooooooooooononnonoooonoooonnnooooooooooooooooooooooooooooooooooooo`aBBooooBBBBooooooooooononnonoooonoooonnnoooooooooooooooooooooooooooooooooooooBB``ooooooooBBBBoonooooonnnoooonoooonnnnooooooooooooooooooooooooooooooooooooooBB``ooooooooBBBBoonooooonnnoooonoooonnnnoooooo",
    right: "oooooooooooooooooooooooooooooooo`aBBooooBBBBooooooooooononnonoooonoooonnnooooooooooooooooooooooooooooooooooooo`aBBooooBBBBooooooooooononnonoooonoooonnnoooooooooooooooooooooooooooooooooooooBB``ooooooooBBBBoonooooonnnoooonoooonnnnooooooooooooooooooooooooooooooooooooooBB``ooooooooBBBBoonooooonnnoooonoooonnnnoooooo",
    rescueBase: "oooononomhogoonooaog`fff\\]BBGFBBXfYeBBBBBPBBQBBBooooooooooooooooooooooooooooooooeoooooooeoooooooioooooooioooooooenoooooojoooooomioooooookoooooonennooonoloooooomandooocohoooooom_nBoonBoeoooooonBBBoooBBBnnooonnBBCklkBBB_kllml`ooooooooooooooooXTXTTZUZVWZYYZVWooooBBBBZWZWWZWZ\\\\aa``\\\\ooooBBBBoooonBo`dfEaQdeiUZTZoooonoBoggfBefegnomncfBBkckddBnBkdBiBjlnolefjilnmnjhgkkjlnojefjilnoolghlmoooonllnonoonnnnnooooo`CXBnnmmSYBZJ_UZoo_BooooBBBBB[BXBYBXY]Y]gYfWooooBBBBB]BYBYBXY]Y]hYgYknmnBoaoF`dffhRcocogYUZTonnBhmBmggfgoooooooofcBBoBoBebBmBooonkijnnmnmnllmmlononjijmnoooonlmnooooooooooooooooooooonoG_BYmoooBZSYnnB\\^KZUnonoBBBBBYBZBXBXTeSb]Y]YnonoBBBBBZB]BYBWXfUe]Y]Y",
    mountainTruck: "BBBBBBBBBVBBBBWBTTFBBBUVSMPNROORB]DEBG_BfmoooomfB_GONH`BlooooookB^DRRE_BZ`ddde_ZB^HQQC^BTefeefgVBDFBBFBBlihfhikkBCFBBFBBjigfcfilBZBBBB[BnmmknmmmolcBBemmooooooooljcWaflnBBafeaBBiiihhiiiBBBBBBBBZZZYoo^^hBhBBBBB]CLBC]BJCEDFoooogPgPkdldmcmecmgmBBBBoooobUbUdBdBaB_BB`B_abSSjj\\ZkikiTYUYml`]lm__BBOQBBooBBBBnQoOBBgkBBjhBBBBBBBBBBBBBBBBCBPBBCBPooooBB^_BaB`ooooflknmenjBBBBlmlkRBSBBBBBTBRBBUBRBBBBnnnnTBUBLBMBTBUBBTBTBBBBooon]B]BOBNBYBWBBYBWRRRRRRRRogBZKZooj_B[EKijBBBBBBBBBBBBRPLYBBBBRNBB[Wc_BRBQReQakh^DkieWBEEJGBafookjBBBBBBBBNBBBBBRBBBBBBjBQBVBVHBHBUTBBBBKPBBBBnkmioojnYBPBekB_BBefBYBQoonjooooBBBBBXBYBXBVB]B]\\B\\BooooBBBBBWBXBSBTB]B[\\B\\BBWBYRLSBY\\ZBBBijYBNBnmnnQUQTTPSOWWQQGGKLBBBBnnmmPUKPUQNJYYQQBBBBBBBBoogg\\eBRdGVNmmB]BBIJTB\\UoojlBBBBBBBBBBBBcfaBYfhfXBZaBBBBBBBBBBBBBBBBBBBBBBBBdkmoooooooljoooooooooooonoommnoomnnnnnoooooooonoooooooooooooooooooooooooBBBBBBBBBBBBBBZ\\BBBBIJBBPBCBBBBBBBYkS`_aBDBBJJBB^BBBBMBFBBlm^\\_ZBSBEKJBBdBWBBWBLBBnoUBRBaeCPKJJFeBeBB]BJBBooT`B[lnhlKJKJdBdBBbB[BBooeg^cooooKKKKdBbBBdBbBBnnhhdcooooKKKKcB\\BBdBdBBnngdc_ooooJJKK^BJBBdBcBBno`S[BonniJJKKYBDBBdBXBBooBKBLjgOBJJFJMBEBB_BBBBnkTYSXWCBBJJBBBBBBBNBBBBkY\\RZ\\BBBBIJBBZcPSfDRBmfBWIKSRYj\\iooooFjBBiBgBnnBBKBZBJXS]ooooKcIccUBBgf\\ZBLBZjeibooooBBBBBBBBBBBBBBBBXfhfXBBBBBBBBBBBBBBBBBBBBBBBBBBBdkmoooooonljoooooooooooonoommnoomnnnnnoooooooonoooooooooooooooooooooooooBBBBBBBBBBBBBBBBBBBBIJBBPBBBBBBBBBYkBBBBBDBBJJBBaBBBBMBBBBlmBBBBBUBBJJBBdBVBBWBBBBnoBBBBgiBUJJIBeBeBB`BKBBooR`BZmnglKJKIdBdBBbB[BBoodg^cooooKJKKdBbBBdBaBBnnhhdcooooKJKKbB[BBdBcBBnngdc_ooooJJJJ\\BIBBdBcBBno`S[BnllhJJJKXBBBBdBXBBooBBBBfbRBJJBIMBBBB^BBBBnkBBBBRCBBJJBBBBBBBNBBBBkYBBBBBBBBIJBBBdBSaBRBhhBBBBSRBBBBooooBeBBdBdBffBBBBZBBBBBooooBiBhfBBBhjBBBBBZBBBBooooZlohKBBBOjojEBfB]monZBBBflnmgBBBggggggggQkoofBBBBgoomB^BXloohBBBelnniBBBggggggggQQQQQQQQooYKYBhojgJF[BajBBBBBBBBBBBBPSYKBBBBDBRORBQBW[_ddQaQhkC_dVliFKBEoojkBGfbBBBBBBBBBBMBRBBBjBPBBBBBTBTBBGBGBBTSLPBBjmhmBBBBooniBYBPB]djdeBBooknXBQBooooBBBBBYBXBXBXB]B]\\B]BooooBBBBBXBVBUBSB\\B\\\\B[BWBZBKSBSYBX]jlBBnnnnBYBNUQTPPTPTRQVVLLGHnnlmBBBBVRPLRVLQSS[[BBBBooggBBBBe[RBGeMWB^mlIIBBookjBUU\\BBBBBBBBBBBBifWBcfb`YBXfBBBBBBBBBBBBBBBBBBBBBBBBooooljekmnooooooooooooooonnnnmooonmmoooonnoooooooooooooooooooooooooooooodBbBBdBbBBoohhcdooooJKKKcB[BBcBdBBoogec^ooooJJKK]BJBBeBeBBooaTZBmmlhJKJKVBKBBdBVBBooBUBSe`PCJJFJMBEBB\\BBBBnl]^Z_SBEBJJBBBBBBBNBCBBlZ_S_^CBBBJJBBBBBBBBBBBBBBBB]\\BBBBJJBBOBBBBBBBBBZkS[\\[BBBBJJBB_BBBBMBEBBlmXSYSCWBBJJBBeBVBBYBDBBnnKBLBgjBQKJJFcBcBB_BIBBnnT`BZnoinKKKJcBcBBcB\\BBnoeg^cooooJJKJbZRQChBSBXmfTSIJoooojYj\\iFBBBkBgBBnnYBKBooooXI]ScKdIUdBB\\[gfBZBLooooejcjBBBBBBBBBBBBieVBBBBBBBXfBBBBBBBBBBBBBBBBBBBBBBBBooooljekmnooooooooooooooonnnnmooonmmoooonnoooooooooooooooooooooooooooooodBbBBdBbBBoohhcdooooJKKKcB[BBcBdBBoogec^ooooJJJK`BLBBeBeBBoo`SZBnmkfJKJKWBBBBdBUBBooBBBBjgUBJJBIMBBBB`BBBBnlBBBBVBBBJJBBBBBBBOBBBBlZBBBBCBBBJJBBBBBBBBBBBBBBBBBBBBBBJJBBOBBBBBBBBBZkBBBBBBBBJJBB^BBBBMBBBBlmBBBBBSBBJJBBeBVBBWBBBBnnBBBBcfBSJJIBcBcBB]BIBBnnT`BZlnhlKKJIcBcBBcB[BBnodg^booooJJKJcBRBBcBSBBhhTSBBooooBBBBeBBBBeBeBBfgYBBBooooBBBBjBhBBfBBBBhiBZBBooooBBBBRloiRBBBBgomWBfBXlon]BBBemnmgBBBggggggggmoogKBBBioojEBaBhoomZBBBgmnmgBBBggggggggnnBBJIBBejejOBNBimhBmjBioooo\\[MDjnhnKUBTPeF_mjjbBNBBIFBBZZJBBBBBBBBBjiBBQRBBMEBBZZXYBBBBW\\BBlkBBoooo[]FL_dfhBTKUimciYKYCMBBBDJBBBBYWBBBBhiBBBBBBQSBBBMBBBGWXBBBBkkBBPBBBBBPPBBFFBBBBBBBBhibbhhbbBBPPBBPPBBBBBBBBjjbbiiccBBPQBBPQBBBBBBBBjjbbiiccBBccBBPQBBBBBBBBkkbdkiedBBCabGDJDBFGGFBB]Tclni\\UBKSSVUTXoooooomgJbhfhjmnhmnnmnmmjmmmmnlmX]aaca_[_acedcb`]]^_]^__``aaa`^^e]aTXeMaooooOOBBooooNKBBZWBBQSGHBBBBBBBBBBJHBBDCc`IB_cBJBBBBCCBBoohhBBBBgeca[eTaooooOPBFooooeab[`dQRXWBBBBBBBBBBBBGJd_TNd`IB`cBJBBBBCCBBoohhBBBBBBBBBBBBDCDCDBIJGBBBCCEFBDVa``c_VMLEBBBBBBBBBBBBBBBBBBBBBBBBFHGEEIIGGGGGBBBBBBBBBBBBBBGLJJKFECCBBF[fgklj^RRGBBBBBBBBBBBBBBBBBBBBBBBBIJJHHIJHHGIHBBBBBBBBBBBBBBKQSUUSLFDBTU`ijmnld[YXomoooooonmnnkkkkkkjkkkjjOPNPOOOOONNO`eEBigNUoonoBBBB^XFBmmBB\\U[TU_U_RRZYZWRRooooEEEEZSYRS\\SYXXff]\\VVooooDDDD",
    rearShutter: "nn^^ooooooooooooooooooooooooBBBBooooB^B\\ooooooooooooBBBBB^B\\B^B\\ooooooooooooBBBBB^B\\B^B[ooooooooooooBBBBB^B\\B]B\\ooooooooooooBBBBB^B\\B]B\\ooooooooooooBBBBB^B[B\\B[ooooooooooooBBBBB^B[B[BYoooooooooolkBBBBB^B\\BFBFooooooooooooBBRRYaXbooooooooooooXRXSSXSXRSWVVWSRooooBBBBWSVRSWRXTTXXVVRRooooBBBB",
    cableTerminal: "BBooBBooBBBBooooBBooBBooooooooooooooccbcoooooooommBBmmBBooooBBBBYZBB\\\\BBUUPPUUQQooooBBBBUUPQUUPPVRQBRVBQooooBBBBWWQQSSBBUUQQUUPQooooBBBBUUPQUUOOVRQBRVBQooooBBBBWWQQSSBBWWDEWVFGooooBBBBWWRQYZRSTTCEWVFGooooBBBBVVRQYZRSTTCEXWFGooooBBBBVVQPYZRSTTCEXWFGooooBBBBWVRQYZRSTTCEXWFGooooBBBBWVRQYZRSTTCEXWFGooooBBBBWVRQYZRSTTCEXWFGooooBBBBWVRQYZRSTTCEXWFGooooBBBBWVRQYZRSTTCEWVFGooooBBBBWVRQYZRSTTCEWVFGooooBBBBVVRQYZRSTTCEXVFGooooBBBBVVQPYZRSTTCEXWFGooooBBBBWVRPYZRSTTCEYYGHooooBBBBWVRQYZRSBBBBBBcboBoBoBoBoBoBBoBoBBbboooooooooooooooooooooooooooooooooooooooooooonnnomnommonlmmnnnmmmnnmmnooooonoooooBBBBBBBBBBBBBBVVFEZZBBBBllllBBUUBBUUFGYYBBBBBBBBllllBBBVBBVBBBonBBnmBBBBlnnnjihhoooooooonnnmoooocdefnnmmooooBBBBBBBBBgcaaeeb`blljjkmkjkhdacffbadnlijmmjikooooooooooooooooooBBZZDDBBCBBBSbSbBBCNBBNCIIIIIIIIIIII\\UEICBBBBBB[kcBCBBBBBBBnnjdacjomjnoooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooo[iYih[gZ^^ONZUbcBBBBoooo]k]kj]k\\]^ONPN^]BBBBoooofkckkfld\\[ONPO^_BBBBoooodggigdjiTTIIUT``JKDCnnooDEBBBBZZBBBBbSbSBBNDBBDNIIIIIIIIIIII]ZBCBBBBCHDWknBBBBBBBBBcmnonikoleadiooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooh[gZ[iYiON^]cbZUooooBBBBj]j\\]k]jMM]]^^OMooooBBBBjekcfjbkML[Z^_POnonoBBBBechfcdefHGQRb`UTmnnnKLDE",
    gondolas: "oooooooooooooooooooooooooooooooooonnmnooooooooomoomkkmooooooooomoomjjmooooooooomoomjjmooooooooonooljjmooooooooonoomjjlooooooooonooliiloooooooooonmjfgjmoomkkklnngefdbhkkkjhgfiijoomjkmoooooooooooonmnnooooooooooooooooooooooooooooooooooooooooooBBBBBBBBBBBBBBBBVPb]GX`hBB^^nnkjoo[]ebBBcNeWCg[iTW[[nnhgoooojeBBnmmomkjjlnnnonnnonmmmmnnnoooooWKWPBBBBBB]]BVBKooooBBlBZZQQZZQQmnmnijjj]]KK]]KKTUBBacBBQQPPBBBBonBBooBBRTkkTWBBlhliBbBboonnoonnoooooooogeggjkjlooooooooBBBBJ\\C\\BB^]XBCBooooBaBhfUgBPQTSBBZ_Z^HEooooB^beMNLL]]BBomomejdiUQJNVYIELKLL]]BBomomejejVQHLRVKINLLL^^BBonondieiZVEIQVMK]]BBONLLoonojdjdQVNKZVFI]]BBMMLLooookejeRVLIWRHM]]BBNOLLoooojdjdWZIFWRJNORTTSNTRXXBBOPWWeennoooodckkoooo_C_CYPZPZNXRK[PZgkciooooRYTWbD`H[H_EUSSWoooooooooooomnnnnooooonmBBBVlnooooBBBBBUjnooooBBBBBjnoooooBBooooooooooooBBBnooooonBBBBBoooooooBBooooooooooooooooooooooooNRRTSPTTXXBBOOWWeenmooooiiggcdklC_C_PXPXNZRWYLXPjijjjghcYPVSDdG`H[E`SUVRoooooooooooonnooooooomnmBBBooooniTBBBBBoooonkVBBBBBmoooonkBBooooooooooooBBBnooooonBBBBBoooooooBBooooooooooonoooooooooooooooooooooooooooooooooooooooooooooooooooooonnmoomoooooooooomkkmomoooooooooomjjmomoooooooooomjjmonooooooooooljjmonoooooooooomjjlonooooooooooliiloonmljkkmoomiggjnngfhheikkkjfdcgijoooooooooomkkmoooooooooooonmmoooooooooooooooooooooooooooooooooooBBBBBBBBBBBBBBBBVPb]GX`hBB^^nnkjoo[]ebBBcNeWCg[iTW[[nnhgoooojeBBnmmomkjjlnnnonnnonmmmmnnnoooooWKWPBBBBBB]]BVBKooooBBlBZZQQZZQQmnmnijjj]]KK]]KKTUBBacBBQQPPBBBBonBBooBBRTkkTWBBlhliBbBboonnoonnoooooooogeggjkjlooooooooBBBBJ\\C\\BB^]XBCBooooBaBhgUhBPQTSBBZ_Z^HEooooB^beMNLL]]BBomomejdiUQJNVYIELKLL]]BBomomejejUQHLRVKINLLL]]BBonondieiYVEIQVMK^^BBONLLoonojdjdQVNKZVFI]]BBMMLLooookejeRVLIWRHM]]BBNOLLoooojdjdWZIFWRJNORTTSNTRXXBBOPWWeennoooodckkiigg_C_CXPYPYNWRKZPYgkciijjjPYSWbD`HZH_EURSVoooooooooooomnnnnooooonmBBBVlnooooBBBBBUjnooooBBBBBjnoooooBBooooooooooooBBBnooooonBBBBBoooooooBBooooooooooooooooooooooooNRRTSPTTXXBBOOWWeenmoooooooocdklC`C`PYPYNZRXZLYPoooojghcYRVTDdG`H[E`TUWRoooooooooooonnooooooomnmBBBooooniTBBBBBoooonkVBBBBBmoooonkBBooooooooooooBBBnooooonBBBBBoooooooBBooooooooooonoooooooooooo",
    gondolaDoors: "ooooooooooooooooooooooooooooooooBBaaacBBooooBBBBonnoononlmknonnnoononmmlmoooooooooooooooooooooooooooooooooooooBBaaacBBooooBBBBonnoononlmknonnnoononmmlmooooo",
    railPlatform: "ooooooooooooooonoolmlllmddddddddddddWWLMaaBBkhjigkgjdaBB`eBBXKLLVVLLljlmkkkkaaBBY_BBXDLDBXCMBBnnkkccaaBBTQBBXDLDDXDMBBnnkkccaaBBUUBBXDLDDXDMBBnnkkccaaBBUUBBXDLDDXDMBBnnkkccaaBBUUBBXDLDDXDMBBnnkkccaaBBUUBBXBLDDXDMBBnnkkccaaBBRTBBXXLMJXKMinnnkkkkaaBB^WBBXXLMWXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BBXXLMXXLMnnnnkkkkaaBB``BB]\\DEXXLMnnnnkhjiaaBB``BB]^BBaaBBelcmmmklXYBB[[BB``\\\\ed``eodoBBBBZ\\WX_`YZBBBBBBBBBBBBBBBBBBBNBBPB]]BBaaBBdldmlllm]\\BBYXBB``\\\\cc``doeoBBBB^^[Y\\[XWBBBBBBBBBBBBBBBBBBBQBBNBnmkkoonmoooo`^`^oonnoonnmnjkoonmooooVT_]aaRSijZYnnjjoommoooo^\\^[aaRRaaRRnnlkoommoooo`\\VTigZZaaSRVVOooooooNUV]_coooonmb]^hggooooookgaooolmmmmlooooooooooooooo]YBBacB_onooFHNPb^BBSUFDBBQOBBBBBBBBcg`eBBMOBBBBoooooooooooolkhiooooooooooooooBonBBBBonBBBBBBBBBBBBBBBOQBBBBgcdaBBOMBBBCoooooooooooolkhiooooooooooooooBonBBBBonBBBBBBBBB",
    rescueTrain: "hoonjjnoogooooooooooooomdcmoonooooooooooooolUVloooooooooooooooniRSlooooooooooooooonjSSjnoooooooooooooomhRSkoooooooooooooonliRRglooooooooooooBHleMOhlGBoooooooooogjlgXXfmkhoooooooooooonj``inooooooooooooooomijmooooooooooooolmnnlllmmmoooooooooojjjjjjjjjjjjjjjjjjjjLKacYXee_\\_\\mmmmECdjCFkfBCEfoojBBPJBenomDHDBBlnonBBBBBlnnlBBfgihklkjhBDJioobFBQJDfoogBHDBBelonBBBBBgklkBBcdgfijihfBBDgooeKBQIBdnojCIDBB]gg]BBBBBV]]VBBBBCCDFEDBBBBlooaHBPGBkooeBHCBBmoniBBBBBkmliBBdfhhklihgojIGBBB[oomXENNFaoonjBCCBjnnmiBBBBimkkjggfghjomQIBBFSnoncFNOFWmonjBCCBinnmiBBBBimkkjggfghjojIFBBJZoomXENOGboonjBCCBjnnmiBBBBimkkjggfghjonQBBBHSnoodBKOFWmookBBCBinnmiBBBBimkkjggfghjbaBC[[SSjjkkh`i`bcGEdaDGfgBB``BBooooBBBBghBBgfBBRSBBSSBBooooBBBBTTBBTTBBRSBBRRBBooooBBBBTTBBTTBBRSBBRSBBooooBBBBTTBBTTBBRSBBRSBBooooBBBBTTBBTTBBSTBBRSBBooooBBBBTTBBTTBBSOSOSWSWSSXWWWRSooonmBmBYTXTTYTZXX``__XXooooBBBBPMHLPPPOQa^[\\`a`_ajjghikjiib_]^aa``bjgefijhhioooooooooooooooooolljjoooo[M[M]J]JYOZONZN[]]RU\\\\VUBBBBBEBFBBBBBBBBddddddddnnTe^EonoBZe^HBoDDDDDDDDffffffffonBBBBooomBBBBloBBBBBBBBIYTI\\HRUfeBBOOQOddkkoooolnooooononkjnmlooooononlloooooddddddddnoE_dTonoBG]eZBoDDDDDDDDeeeeeeeeooBBBBnoomBBBBloBBBBBBBBSJKSG\\TSBBddSSOOooooddkknooonmlllnnnonoooonlmmnnnooooo\\^cd]\\ebhheeBBBBBBBBooBBXg\\ig[ha__BBnlonEBUKoooo[^de]Zc`hheeBBBBBBBBooBB[g`igVh[__BBmonoBFMUooooUBQSBXBSBBdcTTBOooooeekkTBTBBVBVBBTTUTBBooooBBBBUBTBBVBUBBYYVVBBooooBBBB^VSPR\\QScchhUUKJooooBBijmmmonmnmmnmmommnonnnmmnnmooooonnmonmnmmnnnonnnonmnmmnnnooooooooooooonokbajnooooooooooohXXhnoooomooooomdTTgnooookloooongTSenoooooooooomg\\[hooooooooooookcdkoooooooooooonijnooooooooooooooooooBBBBBBBBBBBBBBBBKJkkJIggZ[[[mmmmEDmmDDmmBCEfooiBBOJRfnonUFBBknooolBH_mnnnml_llllnnnmlBDJjoobFBQJVloohRGBBmnoonkBH_mnnnmm_mlllnnnllBBDgoofKBQJRfnomVIBBknoonlBH_mnnnmm_mlllnnnmlBBBmoobHBPGTmoohRHBBlnoonkBH^mnnnmm_mlllnnnllojIGBBB[oom\\IMMHfooomWBBTmnnmmkNNkmnnnmmmkkmnomQIBBFSnongKNOI[moomWBBUmnnmmkNNklnnnmmmkkmnojIFBBJZoom\\HMOJfooomWBBUnnnmmkMNklnnnmmmkkmnonQBBBHSnoohGKOI[moomVBBUmnnnmkMMklnnnmlmkkmn]]SS]]SSjjkkiiiiccGGbbGGbbBBbbBBooooBBBBggBBggBBRSBBSTBBooooBBBBTTBBTTBBRSBBRSBBooooBBBBTTBBTTBBRSBBRSBBooooBBBBTTBBTTBBRSBBRSBBooooBBBBTTBBTTBBSTBBRSBBooooBBBBTTBBTTBBmnoonnnlmmmmnmnoonnnmmnmmooooomnnonnnlmmlmnmnoonnnmmnmmooooomnnonnnlmmlmnmnoonnnmmnmmooooomnnonnnlmmlmnmnoonnnmmnmmooooomnnonnnlmmlmnmnoonnommnmmooooooooo`g_eMYQVMVIYTUSUaB`Bmnnoonnllmklomnnoooommnlmooooomnnoonnllmklomnnoonnmmnlmooooomnnoonnllmklomnnoonnmmnlmooooomnnoonnllmklomnnoonnmmnlmooooomnnoonnllmkmomnnoonnmmnmmooooooooog`d^QVMYHYLVB`B`UUUT",
    trainDoors: "oooooooooooooooooooooooommnnnmnmmnmmnnmnnnmommnmmoooooooooooooaaQRQQaaPQPQoooo"
  };

  // src/lte/eventClass/volcano-evacuation/StationKit.ts
  var cream2 = 16774361;
  var coral = 16733239;
  var red2 = 12857639;
  var sun = 16757275;
  var teal = 376231;
  var coast = 553862;
  var brass = 14846507;
  var alloy = 11648450;
  var ink = 2307144;
  var tread = 2565689;
  var glass = 1658980;
  var sky = 5815241;
  var light = 16773276;
  function emblem(size, color = cream2) {
    return new Shapes().box(color, 0, 0, 0, size, size * 0.33, 0.022).box(color, 0, 0, 3e-3, size * 0.33, size, 0.022);
  }
  function beacon() {
    return new Shapes().turn(
      [
        [0, 0.142, ink],
        [0.063, 0.142, ink],
        [0.082, 0.124, alloy],
        [0.09, 0.116, red2],
        [0.2, 0.107, coral],
        [0.236, 0.082, sun],
        [0.245, 0, light]
      ],
      9
    );
  }
  function pane(width, height, frame = ink) {
    return new Shapes().relief(0, 0, 0, width / 2, height / 2, frame, 12, 0.31).relief(0, 7e-3, 7e-3, width / 2 - 0.035, height / 2 - 0.033, glass, 12, 0.35).strip([
      [
        [-width * 0.36, -height * 0.22, 0.014, glass],
        [-width * 0.16, -height * 0.22, 0.014, glass]
      ],
      [
        [-width * 0.02, height * 0.35, 0.014, sky],
        [width * 0.18, height * 0.35, 0.014, sky]
      ]
    ]);
  }
  function wheel(r, w, hub, rugged = false) {
    const part = new Shapes().turn(
      [
        [-w, 0, tread],
        [-w, r * 0.84, tread],
        [-w * 0.58, r, tread],
        [w * 0.61, r, 3421508],
        [w * 0.89, r * 0.91, tread],
        [w, r * 0.63, ink],
        [w * 0.91, r * 0.6, alloy],
        [w * 0.98, r * 0.46, hub],
        [w * 1.09, r * 0.24, hub],
        [w * 1.11, 0, cream2]
      ],
      12
    );
    if (rugged)
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        part.mount(new Shapes().box(3618626, 0, 0, r * 0.955, r * 0.29, w * 1.55, 0.073), 0, 0, 0, a);
      }
    return part;
  }

  // src/lte/eventClass/volcano-evacuation/StationCrossings.ts
  var lineY = 2.76;
  var climb = 0.187;
  var doorXs = [-4.34, -1.49];
  function cableTerminal() {
    const s = new Shapes().box(coast, -2.818, 0.133, 1.136, 4.597, 0.266, 1.173).box(cream2, -2.818, 0.261, 1.136, 4.627, 0.058, 1.197).box(sun, -2.818, 0.299, 0.741, 4.589, 0.018, 0.132);
    for (const x of doorXs) {
      s.box(teal, x, 0.303, 1.249, 0.684, 0.025, 0.136).box(teal, x, 0.307, 1.353, 0.115, 0.024, 0.287);
    }
    for (let i = 0; i < 13; i++) s.box(ink, -0.731 - i * 0.344, 0.31, 0.741, 0.162, 0.028, 0.143, -0.025);
    s.box(ink, -1.476, lineY, 0, 7.448, 0.061, 0.063).box(
      ink,
      -13.32,
      lineY + 8.12 * climb,
      0,
      16.24 * Math.hypot(1, climb),
      0.061,
      0.063,
      -Math.atan(climb)
    );
    const pylon = new Shapes().shell(
      [
        [0.013, -0.87, 0.87, 0.655, 0.169, ink],
        [0.188, -0.85, 0.85, 0.64, 0.169, teal],
        [0.288, -0.77, 0.77, 0.564, 0.183, teal],
        [0.311, -0.77, 0.77, 0.567, 0.183, cream2],
        [0.57, -0.702, 0.702, 0.542, 0.181, cream2],
        [0.573, -0.63, 0.63, 0, 0, cream2]
      ],
      2
    ).box(red2, 0, 1.569, 0, 0.312, 2.276, 0.377).box(coral, 0.047, 1.569, 0, 0.338, 2.276, 0.337).box(ink, 0, 2.692, 0, 1.626, 0.273, 0.523).box(sun, 0, 2.875, 0, 1.777, 0.118, 0.526).mount(beacon(), 0, 2.931, 0);
    for (const side of [-1, 1]) {
      pylon.box(coral, 0.387 * side, 1.538, 0, 0.14, 2.063, 0.213, side * 0.228).mount(wheel(0.225, 0.071, brass), side * 0.568, 2.684, 0.289, 0, Math.PI / 2);
      for (let i = 0; i < 4; i++) pylon.box(cream2, 0, 1.813 + i * 0.184, 0.184 * side, 0.532, 0.053, 0.09);
    }
    return s.mount(pylon, 1.513, 0, 0);
  }
  function gondolas() {
    const s = new Shapes();
    for (const door of doorXs) {
      const cabin2 = new Shapes().shell(
        [
          [0.254, -0.851, 0.851, 0.407, 0.251, ink],
          [0.282, -0.938, 0.938, 0.477, 0.264, tread],
          [0.36, -1.057, 1.057, 0.548, 0.286, coral],
          [0.557, -1.118, 1.118, 0.629, 0.298, coral],
          [0.682, -1.122, 1.122, 0.646, 0.306, red2],
          [0.713, -1.122, 1.122, 0.648, 0.306, cream2],
          [0.821, -1.122, 1.122, 0.651, 0.305, cream2],
          [0.847, -1.122, 1.122, 0.653, 0.304, ink],
          [1.139, -1.146, 1.146, 0.669, 0.312, glass],
          [1.482, -1.102, 1.102, 0.653, 0.308, 3306122],
          [1.525, -1.097, 1.097, 0.641, 0.311, ink],
          [1.547, -1.146, 1.146, 0.668, 0.304, coral],
          [1.664, -1.104, 1.104, 0.637, 0.323, coral],
          [1.731, -1.011, 1.011, 0.549, 0.289, coral],
          [1.768, -0.917, 0.917, 0.417, 0.214, coral],
          [1.781, -0.636, 0.636, 0, 0, coral]
        ],
        3
      ).box(ink, -0.285, 0.961, 0.658, 0.788, 1.133, 0.064).box(alloy, -0.285, 0.436, 0.663, 0.794, 0.074, 0.148).mount(pane(0.648, 0.611), 0.511, 1.187, 0.67).box(cream2, 0.112, 1.172, 0.672, 0.061, 0.702, 0.033).box(ink, 0, 1.78, 0, 0.881, 0.09, 0.499).box(alloy, -0.117, 2.135, 0, 0.133, 0.762, 0.155, -0.326).box(ink, 0.016, 2.59, 0, 0.15, 0.358, 0.15).box(sun, 0, 2.677, 0, 0.726, 0.174, 0.15).box(cream2, -0.696, 1.166, 0.669, 0.048, 0.718, 0.039).box(cream2, 0.887, 1.166, 0.643, 0.052, 0.718, 0.046);
      for (const x of [-0.715, 0.715])
        for (let j = 0; j < 3; j++) cabin2.box(red2, x, 1.78, (j - 1) * 0.147, 0.27, 0.032, 0.051);
      for (const side of [-1, 1]) {
        cabin2.box(cream2, side * 0.34, 1.178, -0.646, 0.063, 0.716, 0.045).box(cream2, 1.122 * side, 1.175, -0.066, 0.083, 0.718, 0.066).box(sun, 1.093 * side, 0.588, 0.196, 0.085, 0.119, 0.217).mount(wheel(0.127, 0.064, brass), 0.234 * side, lineY + 0.024, 0, 0, Math.PI / 2);
      }
      s.mount(cabin2, door + 0.285, 0, 0);
    }
    return s;
  }
  function gondolaDoors() {
    const s = new Shapes();
    for (const x of doorXs) {
      s.box(coral, x, 0.973, 0.706, 0.724, 1.123, 0.044).box(cream2, x, 0.763, 0.734, 0.724, 0.099, 0.027).mount(pane(0.628, 0.635), x, 1.175, 0.734);
    }
    return s;
  }

  // src/lte/eventClass/volcano-evacuation/StationRoad.ts
  function shelterExit() {
    const s = new Shapes();
    for (let i = 0; i < 7; i++) {
      const y = -0.2 * (i + 1), z = -1.28 + (i + 0.5) * 2.4 / 7;
      s.box(
        [13486007, 10268336, 7964812, 5793654, 3822696, 2700873, 2173499][i],
        0,
        y - 0.11,
        z,
        2.34,
        0.22,
        0.346
      ).box(ink, 0, y + 4e-3, z + 0.14, 2.314, 9e-3, 0.049);
    }
    s.box(14010545, 0, -0.105, -1.278, 2.4, 0.211, 0.13).box(ink, 0, -0.27, 1.26, 2.64, 2.73, 0.28).box(coast, 0, 0.494, 1.405, 2.5, 0.948, 0.17);
    for (const side of [-1, 1]) {
      const x = 1.251 * side;
      s.box(8884891, x, -0.59, 0, 0.235, 1.79, 2.61).box(cream2, x, 0.291, 0, 0.285, 0.124, 2.659).box(coast, x, 0.69, 1.086, 0.287, 0.89, 0.922).box(teal, x, 0.63, 0.635, 0.323, 0.869, 0.192).box(cream2, x, 0.824, 0.533, 0.183, 0.233, 0.061).box(ink, x, 0.602, 1.127, 0.337, 0.553, 0.664).box(coast, x, 0.446, -0.413, 0.068, 0.22, 1.459).box(sun, x, 0.594, -0.419, 0.083, 0.089, 1.548).box(ink, x, 0.371, -1.213, 0.302, 0.322, 0.297).box(sun, x, 0.526, -1.213, 0.312, 0.117, 0.312).box(light, x, 0.606, -1.213, 0.248, 0.068, 0.248);
      for (const z of [-1.124, 0.31]) s.box(brass, x, 0.485, z, 0.087, 0.24, 0.087);
      for (let i = 0; i < 3; i++) s.box(alloy, x, 0.438 + i * 0.156, 1.122, 0.38, 0.07, 0.58);
      for (const z of [-0.973, -0.636, -0.299]) {
        s.box(cream2, side * 0.997, -0.293 - (z + 0.85) * 0.57, z, 0.057, 0.099, 0.212, 0, 0.53);
      }
      s.mount(beacon(), side * 1.076, 1.38, 1.057);
    }
    const roof = new Shapes().shell(
      [
        [1.046, -1.35, 1.35, 0.553, 0.126, ink],
        [1.118, -1.459, 1.459, 0.661, 0.171, coast],
        [1.201, -1.49, 1.49, 0.691, 0.196, teal],
        [1.223, -1.495, 1.495, 0.696, 0.196, cream2],
        [1.306, -1.495, 1.495, 0.696, 0.196, cream2],
        [1.327, -1.473, 1.473, 0.684, 0.179, coral],
        [1.432, -1.416, 1.416, 0.639, 0.225, coral],
        [1.5, -1.316, 1.316, 0.567, 0.241, coral],
        [1.514, -1.29, 1.29, 0.527, 0.215, coral],
        [1.515, -1.1, 1.1, 0, 0, coral]
      ],
      3
    );
    s.mount(roof, 0, -0.119, 1.114).mount(emblem(0.974), 0, 1.412, 1.114, 0, -Math.PI / 2).box(ink, 0, 0.644, 1.519, 1.89, 0.421, 0.091);
    for (let i = -3; i <= 3; i++) s.box(sun, i * 0.257, 0.642, 1.572, 0.115, 0.35, 0.013, -0.41);
    for (const z of [-1.49, -1.758])
      for (const side of [-1, 1])
        s.mount(new Shapes().box(cream2, 0, 0, 0, 0.548, 0.012, 0.103), side * 0.215, 0.019, z, side * -0.513);
    return s;
  }
  function busStop() {
    const s = new Shapes();
    const canopy = new Shapes().box(teal, 0, 0.191, 0, 1.406, 0.38, 0.525).box(15899463, 0, 0.41, 0, 1.508, 0.092, 0.499).box(15899463, 0, 0.653, 0.205, 1.507, 0.37, 0.063, 0, 0.062);
    for (const x of [-0.68, 0.68]) canopy.box(ink, x, 0.747, 0.177, 0.07, 1.48, 0.071);
    for (let i = -3; i <= 3; i++) {
      const c = i % 2 ? teal : cream2;
      canopy.box(c, i * 0.252, 1.476, -0.022, 0.252, 0.138, 0.813, 0, -0.092).box(c, i * 0.252, 1.352, -0.416, 0.252, 0.185, 0.066);
    }
    return s.mount(canopy, -0.603, -0.109, 2.058).box(ink, 1.549, 0.794, 1.64, 0.092, 1.59, 0.092).box(sun, 1.549, 1.52, 1.64, 0.521, 0.548, 0.122).box(ink, 1.549, 1.54, 1.709, 0.325, 0.271, 0.023).box(cream2, 1.549, 1.602, 1.724, 0.24, 0.089, 0.013);
  }
  function evacuationBus() {
    const s = new Shapes().shell(
      [
        [0.186, -2, 2, 0.56, 0.206, tread],
        [0.231, -2.114, 2.156, 0.67, 0.239, red2],
        [0.34, -2.139, 2.173, 0.702, 0.25, coral],
        [0.61, -2.147, 2.185, 0.714, 0.256, coral],
        [0.658, -2.147, 2.185, 0.714, 0.256, cream2],
        [0.704, -2.147, 2.185, 0.714, 0.256, cream2],
        [0.725, -2.147, 2.185, 0.715, 0.256, sun],
        [0.857, -2.147, 2.185, 0.715, 0.256, sun],
        [0.883, -2.133, 2.183, 0.705, 0.263, ink],
        [0.92, -2.133, 2.177, 0.705, 0.268, glass],
        [1.398, -2.102, 2.084, 0.705, 0.306, 3436932],
        [1.47, -2.09, 2.06, 0.696, 0.306, glass],
        [1.496, -2.095, 2.072, 0.709, 0.306, sun],
        [1.579, -2.067, 2.044, 0.718, 0.31, sun],
        [1.61, -2.038, 2.014, 0.706, 0.315, cream2],
        [1.717, -1.92, 1.894, 0.577, 0.311, cream2],
        [1.734, -1.841, 1.808, 0.466, 0.31, cream2],
        [1.745, -1.521, 1.506, 0, 0, cream2]
      ],
      4
    );
    const tire = wheel(0.291, 0.091, brass);
    for (const side of [-1, 1]) {
      for (const x of [-1.835, 0.726]) s.mount(tire, x, 0.287, side * 0.694, 0, side * Math.PI / 2);
      for (const x of [-1.2, 1.38]) {
        s.box(ink, x, 0.87, side * 0.717, 0.942, 1.256, 0.052).box(1581618, x, 0.742, side * 0.746, 0.863, 0.954, 0.015).box(alloy, x, 0.213, side * 0.722, 0.908, 0.063, 0.191);
      }
      for (const x of [-0.698, -0.212, 0.288, 0.866, 1.867]) s.box(sun, x, 1.183, side * 0.69, 0.062, 0.654, 0.052);
      for (const x of [-0.424, 0.076, 0.576]) s.mount(pane(0.47, 0.566), x, 1.174, side * 0.716, side > 0 ? 0 : Math.PI);
      for (const x of [-0.38, 0.09, 0.56]) s.box(cream2, x, 0.478, side * 0.715, 0.174, 0.24, 0.014, -0.49);
      s.box(coral, 2.012, 1.11, 0.747 * side, 0.167, 0.286, 0.125).box(ink, 2.054, 1.105, 0.625 * side, 0.07, 0.064, 0.285).oval(light, 2.166, 0.613, 0.42 * side, 0.051, 0.118, 0.102).oval(red2, -2.137, 0.615, 0.451 * side, 0.044, 0.102, 0.073).box(coral, -0.303, 1.849, 0.38 * side, 2.216, 0.069, 0.071);
    }
    s.box(ink, 2.19, 0.48, 0, 0.079, 0.194, 0.543).box(cream2, 2.203, 0.28, 0, 0.143, 0.118, 1.031).box(cream2, 2.139, 1.185, 0, 0.041, 0.641, 0.034, 0.199).box(ink, -0.317, 1.764, 0, 2.228, 0.079, 0.826);
    for (const [x, w, h, c] of [
      [-1, 0.68, 0.351, coast],
      [-0.272, 0.657, 0.414, sun],
      [0.419, 0.586, 0.309, teal]
    ]) {
      s.mount(
        new Shapes().shell(
          [
            [0, -w / 2, w / 2, 0.34, 0.083, c],
            [h - 0.072, -w / 2, w / 2, 0.34, 0.083, c],
            [h, -w / 2 + 0.038, w / 2 - 0.038, 0.309, 0.082, c],
            [h, -w / 2 + 0.129, w / 2 - 0.129, 0, 0, c]
          ],
          2
        ),
        x,
        1.804,
        0
      ).box(ink, x, 1.806 + h, 0, 0.078, 0.019, 0.63).box(cream2, x, 1.823 + h, 0, 0.113, 0.018, 0.108);
    }
    s.box(alloy, 1.352, 1.748, 0, 0.576, 0.036, 0.785);
    for (let i = -2; i <= 2; i++) s.box(ink, 1.333 + i * 0.086, 1.771, 0, 0.041, 0.019, 0.648);
    return s;
  }
  function busDoors(sign) {
    const s = new Shapes();
    for (const side of [-1, 1])
      for (const x of [-1.2, 1.38]) {
        const mid = x + sign * 0.216;
        s.box(sun, mid, 0.899, side * 0.765, 0.407, 1.149, 0.029).box(coral, mid, 0.467, side * 0.783, 0.407, 0.276, 9e-3).mount(pane(0.354, 0.667), mid, 1.108, side * 0.79, side > 0 ? 0 : Math.PI);
      }
    return s;
  }
  function rescueBase() {
    const s = new Shapes();
    s.box(13876382, 2.096, 0.065, 0, 1.078, 0.13, 1.407).box(cream2, 2.526, 0.135, 0, 0.096, 0.024, 1.351);
    const canvas = new Shapes().coach(
      [
        [-0.766, 0.443, 0.089, 0.081, coast],
        [-0.757, 0.414, 0.813, 0.74, teal],
        [-0.684, 0.417, 0.885, 0.76, teal],
        [-0.614, 0.417, 0.907, 0.789, cream2],
        [0.43, 0.417, 0.907, 0.789, cream2],
        [0.45, 0.417, 0.913, 0.801, coral],
        [0.588, 0.417, 0.913, 0.801, coral],
        [0.625, 0.417, 0.898, 0.788, cream2],
        [0.682, 0.417, 0.872, 0.763, cream2],
        [0.686, 0.417, 0.788, 0.683, coast],
        [0.646, 0.417, 0.733, 0.633, ink],
        [0.642, 0.417, 0, 0, ink]
      ],
      16,
      0.52
    );
    s.mount(canvas, 1.519, -0.143, -2.046).mount(emblem(0.65, coral), 1.428, 1.199, -2.046, 0, -Math.PI / 2);
    for (const side of [-1, 1]) {
      s.box(coast, 1.529, 0.124, -2.046 + side * 0.784, 1.489, 0.214, 0.105);
      s.box(ink, 2.419, 0.152, side * 0.835, 0.273, 0.301, 0.271).mount(beacon(), 2.419, 0.301, side * 0.834).box(coast, 2.21, 0.479, -2.046 + side * 0.601, 0.037, 1.235, 0.163);
      for (let i = 0; i < 2; i++) {
        s.box(teal, 2.236, 0.451 + i * 0.171, -2.046 + side * 0.601, 0.041, 0.092, 0.163);
      }
    }
    return s;
  }
  function rescueRack() {
    const rack = new Shapes();
    for (const z of [-0.567, 0.567]) {
      rack.box(ink, 0.715, 0.032, z, 1.577, 0.079, 0.074);
      for (const x of [0.043, 1.402]) rack.box(ink, x, -0.064, z, 0.082, 0.223, 0.082);
    }
    for (const x of [0.043, 0.514, 0.958, 1.402]) rack.box(ink, x, 1e-3, 0, 0.077, 0.066, 1.208);
    const sled = new Shapes().shell(
      [
        [6e-3, -0.041, 1.428, 0.239, 0.166, red2],
        [0.061, -0.075, 1.465, 0.292, 0.199, coral],
        [0.204, -0.106, 1.496, 0.316, 0.206, coral],
        [0.221, -0.058, 1.441, 0.244, 0.178, sun],
        [0.118, 0.04, 1.322, 0.196, 0.122, brass],
        [0.108, 0.261, 1.199, 0, 0, brass]
      ],
      3
    );
    rack.mount(sled, 0, 0.046, 0.264);
    for (const x of [0.353, 1.108])
      rack.box(tread, x, 0.283, 0.267, 0.089, 0.045, 0.689).box(tread, x, 0.143, -0.061, 0.089, 0.28, 0.033).box(tread, x, 0.143, 0.588, 0.089, 0.28, 0.033);
    const coil = new Shapes().turn(
      [
        [0, 0.115, brass],
        [0.021, 0.21, brass],
        [0.063, 0.222, sun],
        [0.095, 0.204, sun],
        [0.095, 0.127, 16764497],
        [0, 0.105, brass]
      ],
      12
    );
    for (let j = 0; j < 3; j++) rack.mount(coil, 0.858, 0.043 + j * 0.079, -0.317);
    return rack.box(teal, 0.217, 0.173, -0.308, 0.436, 0.269, 0.403).mount(emblem(0.31), 0.217, 0.325, -0.308, 0, -Math.PI / 2);
  }
  function mountainTruck() {
    const s = new Shapes().shell(
      [
        [0.461, -1.938, -0.099, 0.689, 0.114, tread],
        [0.649, -2.021, -0.041, 0.741, 0.106, brass],
        [1.103, -2.021, -0.041, 0.761, 0.139, sun],
        [1.181, -1.937, -0.041, 0.752, 0.139, sun],
        [1.213, -1.391, -0.041, 0.734, 0.139, sun],
        [1.232, -1.376, -0.041, 0.734, 0.139, ink],
        [1.667, -1.145, -0.081, 0.706, 0.167, 2648197],
        [1.739, -1.137, -0.081, 0.706, 0.174, ink],
        [1.786, -1.2, -0.044, 0.742, 0.189, brass],
        [1.879, -1.154, -0.054, 0.733, 0.179, sun],
        [1.917, -1.048, -0.122, 0.618, 0.151, sun],
        [1.918, -0.932, -0.241, 0, 0, sun]
      ],
      3
    );
    s.box(ink, -2.026, 0.858, 0, 0.101, 0.384, 0.891).box(tread, -2.059, 0.536, 0, 0.184, 0.199, 1.67).box(alloy, -2.166, 0.548, 0, 0.114, 0.167, 0.537).box(ink, -0.858, 1.962, 0, 0.272, 0.096, 1.29).box(ink, -0.318, 0.413, 0, 3.609, 0.223, 1.323).box(ink, 0.706, 1.069, 0, 1.493, 1.258, 1.312).box(tread, 1.486, 0.271, 0, 0.221, 0.122, 1.321);
    for (let i = 0; i < 3; i++) s.box(alloy, -2.084, 0.735 + i * 0.117, 0, 0.025, 0.036, 0.799);
    const tire = wheel(0.473, 0.169, brass, true);
    for (const side of [-1, 1]) {
      const sign = side * Math.PI / 2;
      s.oval(light, -2.026, 0.873, side * 0.582, 0.082, 0.122, 0.127).box(sun, -0.222, 1.475, side * 0.706, 0.083, 0.538, 0.063).box(ink, -1.127, 1.312, side * 0.83, 0.156, 0.293, 0.197).box(teal, 0.712, 1.092, side * 0.673, 1.437, 1.229, 0.121).box(cream2, 0.712, 1.107, side * 0.747, 1.437, 0.118, 0.039).box(ink, 1.439, 1.09, side * 0.653, 0.172, 1.356, 0.207).box(coral, 1.526, 1.537, side * 0.626, 0.043, 0.123, 0.124).box(brass, 1.524, 0.673, side * 0.626, 0.046, 0.134, 0.121).box(ink, -0.398, 0.512, side * 0.791, 0.76, 0.131, 0.285).mount(emblem(0.421), 0.681, 1.446, side * 0.752).box(alloy, -0.196, 1.269, side * 0.784, 0.124, 1.126, 0.129);
      for (const x of [-1.388, 0.656]) {
        s.mount(tire, x, 0.478, side * 0.845, 0, sign).box(ink, x, 1.002, side * 0.832, 0.771, 0.106, 0.389);
        for (const end of [-1, 1]) s.box(ink, x + end * 0.462, 0.876, side * 0.832, 0.357, 0.103, 0.376, -end * 0.981);
      }
      for (const k of [0.216, 0.496])
        s.mount(
          new Shapes().turn(
            [
              [-0.119, 0.114, ink],
              [0.067, 0.122, ink],
              [0.086, 0.112, alloy],
              [0.105, 0.087, light],
              [0.106, 0, light]
            ],
            8
          ),
          -0.855,
          2.042,
          k * side,
          0,
          0,
          Math.PI / 2
        );
    }
    return s.box(coast, 0.731, 1.741, 0, 1.543, 0.116, 1.465).mount(rescueRack(), 0, 1.903, 0);
  }
  function rearShutter() {
    const s = new Shapes().box(ink, 0, -0.644, 0, 0.052, 1.288, 1.142);
    for (let i = 0; i < 8; i++) s.box(coast, 0.032, -0.072 - 0.148 * i, 0, 0.022, 0.126, 1.129);
    return s.box(sun, 0.054, -1.241, 0, 0.033, 0.095, 1.137).mount(emblem(0.649), 0.064, -0.604, 0, Math.PI / 2);
  }

  // src/lte/eventClass/volcano-evacuation/RescueTrain.ts
  function railPlatform() {
    const track = new Shapes().shell(
      [
        [-0.12, -2.92, 23.6, 0.9, 0.26, 7885904],
        [0.015, -2.88, 23.6, 0.83, 0.23, 8807262],
        [0.016, 0, 0, 0, 0, 9530467]
      ],
      2
    );
    for (let i = 0; i < 43; i++) track.box(5848889, -2.6 + i * 0.615, 0.038, 0, 0.22, 0.055, 1.45);
    for (const side of [-1, 1]) {
      track.box(ink, 10.3, 0.062, side * 0.477, 25.96, 0.084, 0.127).box(alloy, 10.3, 0.109, side * 0.477, 25.96, 0.026, 0.107).box(ink, -2.48, 0.296, 0.477 * side, 0.15, 0.528, 0.131);
    }
    track.box(red2, -2.48, 0.53, 0, 0.215, 0.221, 1.38);
    for (const z of [-0.54, 0, 0.54]) track.box(cream2, -2.48, 0.542, z, 0.227, 0.222, 0.235);
    const platform = new Shapes().shell(
      [
        [-0.02, -1.38, 2.43, 0.497, 0.1, 8476486],
        [0.19, -1.38, 2.43, 0.497, 0.1, 11305069],
        [0.21, -1.4, 2.45, 0.512, 0.11, cream2],
        [0.253, -1.36, 2.41, 0.48, 0.095, cream2],
        [0.253, 0, 0, 0, 0, cream2]
      ],
      2
    );
    platform.box(sun, 0.51, 0.259, 0.38, 3.68, 0.015, 0.114);
    for (const x of [-1.16, 2.2]) {
      platform.box(coast, x, 0.847, -0.245, 0.11, 1.232, 0.112).box(ink, x, 1.445, -0.21, 0.285, 0.217, 0.273).oval(light, x, 1.468, -0.074, 0.08, 0.079, 0.034, 8);
    }
    return track.mount(platform, -0.34, 0, -1.2);
  }
  function underframe(s, center) {
    s.box(tread, center, 0.406, 0, 3.22, 0.266, 1.08);
    const bogie = new Shapes().turn(
      [
        [-0.08, 0.188, tread],
        [0.04, 0.188, tread],
        [0.067, 0.149, ink],
        [0.068, 0.09, alloy],
        [0.08, 0, alloy]
      ],
      9
    );
    for (const side of [-1, 1])
      for (const x of [-1.34, -0.88, 0.88, 1.34]) s.mount(bogie, center + x, 0.306, side * 0.51, 0, Math.PI / 2 * side);
  }
  function roofBox(s, x) {
    s.box(ink, x, 1.88, 0, 0.955, 0.106, 0.757).box(alloy, x, 1.948, 0, 0.901, 0.099, 0.706);
    for (let i = -2; i <= 2; i++) s.box(ink, x + 0.135 * i, 2, 0, 0.067, 0.012, 0.52);
  }
  function rescueTrain() {
    const car = new Shapes().shell(
      [
        [0.284, -2.02, 1.78, 0.572, 0.12, ink, 0.39],
        [0.397, -2.188, 1.83, 0.671, 0.15, red2, 0.48],
        [0.542, -2.24, 1.85, 0.711, 0.15, coral, 0.512],
        [0.827, -2.128, 1.85, 0.721, 0.15, coral, 0.46],
        [0.876, -2.091, 1.85, 0.724, 0.15, cream2, 0.42],
        [0.974, -2.05, 1.85, 0.724, 0.15, cream2, 0.421],
        [1.01, -2.023, 1.85, 0.723, 0.15, ink, 0.401],
        [1.54, -1.656, 1.85, 0.69, 0.16, glass, 0.281],
        [1.607, -1.603, 1.85, 0.683, 0.16, ink, 0.27],
        [1.663, -1.588, 1.85, 0.691, 0.16, cream2, 0.26],
        [1.805, -1.471, 1.804, 0.616, 0.17, cream2, 0.26],
        [1.865, -1.371, 1.736, 0.487, 0.17, cream2],
        [1.87, 0, 0, 0, 0, cream2]
      ],
      4
    );
    underframe(car, -0.047);
    roofBox(car, 1.123);
    car.mount(emblem(0.807, red2), -0.576, 1.89, 0, 0, -Math.PI / 2).mount(beacon(), 0.243, 1.87, 0).box(ink, -1.842, 1.304, 0, 0.07, 0.776, 0.082, -0.605).box(tread, 1.987, 1.025, 0, 0.36, 1.132, 1.04);
    const trailer = new Shapes().shell(
      [
        [0.385, -1.79, 1.79, 0.615, 0.146, red2],
        [0.522, -1.822, 1.822, 0.709, 0.145, coral],
        [0.81, -1.822, 1.822, 0.72, 0.145, coral],
        [0.861, -1.822, 1.822, 0.72, 0.145, cream2],
        [1.609, -1.822, 1.822, 0.705, 0.149, cream2],
        [1.692, -1.815, 1.815, 0.691, 0.152, cream2],
        [1.814, -1.753, 1.753, 0.587, 0.158, cream2],
        [1.865, -1.693, 1.693, 0.451, 0.172, cream2],
        [1.868, 0, 0, 0, 0, cream2]
      ],
      3
    );
    underframe(trailer, 0);
    roofBox(trailer, 0);
    const window = pane(0.526, 0.579);
    for (const side of [-1, 1]) {
      const yaw = side === 1 ? 0 : Math.PI;
      car.mount(new Shapes().oval(ink, 0, 0, 0, 0.068, 0.143, 0.174, 9), -2.175, 0.656, 0.389 * side).oval(light, -2.218, 0.664, 0.389 * side, 0.051, 0.092, 0.115, 9).box(cream2, -0.876, 1.3, side * 0.708, 0.122, 0.693, 0.045).mount(window, 1.477, 1.293, 0.722 * side, yaw);
      for (let i = -2; i <= 2; i++) trailer.mount(window, 0.635 * i, 1.283, 0.716 * side, yaw);
      trailer.box(red2, 1.82, 0.932, side * 0.465, 0.056, 0.187, 0.176);
    }
    for (const x of [0.7, -0.38]) {
      car.box(ink, x, 0.964, -0.746, 0.711, 1.349, 0.024).box(sun, x, 0.289, -0.752, 0.713, 0.055, 0.205);
    }
    car.box(coral, -0.469, 1.3, 0.713, 0.695, 0.664, 0.052).mount(emblem(0.452), -0.465, 1.306, 0.747).box(cream2, 0.52, 1.277, 0.718, 1.162, 0.793, 0.04).mount(window, 0.231, 1.293, 0.746).mount(window, 0.82, 1.293, 0.746);
    return car.mount(trailer, 3.951, 0, 0);
  }
  function trainDoors() {
    return new Shapes().box(coral, 0, 0.958, 0, 0.719, 1.347, 0.057).mount(pane(0.425, 0.535), 0, 1.268, -0.034, Math.PI).box(cream2, 0, 0.847, -0.032, 0.72, 0.086, 0.017);
  }

  // src/lte/eventClass/volcano-evacuation/StationModels.ts
  var stationModels = {
    shelterExit,
    busStop,
    evacuationBus,
    left: () => busDoors(-1),
    right: () => busDoors(1),
    rescueBase,
    mountainTruck,
    rearShutter,
    cableTerminal,
    gondolas,
    gondolaDoors,
    railPlatform,
    rescueTrain,
    trainDoors
  };

  // src/lte/eventClass/volcano-evacuation/Stations.ts
  var fleet = [
    ["City bus", "Bus stop sign and bench", "busStop", "evacuationBus", -0.72],
    ["Rescue ambulance", "Ambulance landing", "rescueBase", "mountainTruck", 0],
    ["Local locomotive and coach", "Local train platform", "cableTerminal", "gondolas", 0],
    ["Shinkansen", "Commuter platform and tunnel", "railPlatform", "rescueTrain", 0]
  ];
  var Stations = class {
    constructor(scene, isLocked) {
      this.scene = scene;
      const root = scene.root.parent;
      const stairs = root.getObjectByName("Subway masonry");
      scene.replaceSolids(stairs);
      this.follow(this.part("shelterExit"), stairs.parent);
      for (const [i, [name, platform, base, model, parked]] of fleet.entries()) {
        const service = root.getObjectByName(name);
        const stop2 = service.parent;
        const fixed = stop2.getObjectByName(platform);
        if (model === "rescueTrain") {
          stop2.traverse((part) => {
            if (!(part instanceof Mesh)) return;
            const visible = part.visible;
            part.visible = false;
            this.restore.push(() => {
              part.visible = visible;
            });
          });
        } else {
          scene.replaceSolids(fixed);
          scene.replaceSolids(service);
        }
        this.follow(this.part(base), stop2, model === "rescueTrain");
        const body = this.part(model);
        body.matrixAutoUpdate = false;
        const dock = new Matrix4().makeTranslation(parked, 0, 0);
        const pose = this.animate(model, body, service);
        this.poses.push((time) => {
          const locked = isLocked(i + 1);
          body.visible = locked || service.visible;
          if (!body.visible) return;
          const parent = locked ? stop2 : service;
          parent.updateWorldMatrix(true, false);
          body.matrix.copy(parent.matrixWorld);
          if (locked) body.matrix.multiply(dock);
          body.paint.color.setHex(locked ? 15722218 : 16777215);
          pose(locked, time);
          body.matrixWorldNeedsUpdate = true;
        });
      }
    }
    scene;
    poses = [];
    restore = [];
    part(model, parent) {
      const part = stationModels[model]().part(this.scene, true, StationAO_default[model]);
      part.name = model;
      if (parent) parent.add(part);
      return part;
    }
    follow(part, parent, reverse = false) {
      const turn2 = new Matrix4().makeRotationY(Math.PI);
      part.matrixAutoUpdate = false;
      this.poses.push(() => {
        parent.updateWorldMatrix(true, false);
        part.matrix.copy(parent.matrixWorld);
        if (reverse) part.matrix.multiply(turn2);
        part.matrixWorldNeedsUpdate = true;
      });
    }
    animate(model, body, service) {
      switch (model) {
        case "evacuationBus": {
          const hinge = service.children.find((child) => child instanceof Group);
          const left = this.part("left", body), right = this.part("right", body);
          return (locked) => {
            const travel = locked ? 0 : Math.abs(hinge.rotation.y) * 0.265;
            left.position.x = -travel;
            right.position.x = travel;
          };
        }
        case "mountainTruck": {
          const rear = service.children.find((child) => child.userData.side === 1);
          const shutter = this.part("rearShutter", body);
          shutter.position.set(1.482, 1.663, 0);
          return (locked) => {
            shutter.scale.y = locked ? 1 : 1 - Math.abs(rear.rotation.y) * 0.54;
          };
        }
        case "gondolas": {
          const door = service.children.find((child) => child.position.x < -2);
          const slider = this.part("gondolaDoors", body);
          const offset = new Matrix4(), swing = new Matrix4();
          const pivot = new Matrix4().makeTranslation(2.63, -2.76, 0);
          return (locked, time) => {
            slider.position.x = locked ? 0 : door.position.x + 4.34;
            const travel = locked ? 0 : -service.position.x;
            const a = Math.max(0, travel - 1.145) * climb;
            const b = Math.max(0, travel - 3.995) * climb;
            const tilt = Math.atan2(b - a, 2.85);
            offset.makeRotationZ(tilt).setPosition(-2.63, 2.76 + 0.5 * (a + b), 0);
            swing.makeRotationX(0.021 * Math.sin(2.84 * time) * Math.min(1, travel));
            body.matrix.multiply(offset).multiply(swing).multiply(pivot);
          };
        }
        case "rescueTrain": {
          const turn2 = new Matrix4().makeRotationY(Math.PI);
          const travel = new Matrix4();
          const leaf = service.children[1];
          const doors = [0.7, -0.38].map((x) => ({ x, door: this.part("trainDoors", body) }));
          return (locked) => {
            const distance = locked ? 0 : service.position.x;
            body.matrix.copy(service.parent.matrixWorld).multiply(turn2).multiply(travel.makeTranslation(-distance * 3.33, 0, 0));
            if (!locked) body.matrix.scale(service.scale);
            const open = locked ? 0 : Math.min(1, Math.max(0, (-0.7 - 0.69 * 0.25 - leaf.position.x) / (0.69 * 0.53)));
            for (const { x, door } of doors) {
              const sign = Math.sign(x);
              door.position.set(x + sign * 0.719 * open, 0, -0.769 + 0.096 * open);
            }
          };
        }
      }
    }
    update(time) {
      for (let i = 0; i < this.poses.length; i++) this.poses[i](time);
    }
    dispose() {
      for (const reset of this.restore) reset();
    }
  };

  // src/lte/eventClass/volcano-evacuation/Display.ts
  var masks = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
  var bars = [
    [0, 5, 6, 2],
    [3, 2.5, 2, 5],
    [3, -2.5, 2, 5],
    [0, -5, 6, 2],
    [-3, -2.5, 2, 5],
    [-3, 2.5, 2, 5],
    [0, 0, 6, 2]
  ];
  var Display = class {
    constructor(scene) {
      this.scene = scene;
      this.sign = new Shapes().box(3156037, 0, 0, 0, 44, 20, 1).oval(16777215, -13, 3, 1, 3.1, 3.1, 1).oval(16777215, -13, -3, 1, 4.4, 2.8, 1).part(scene, false);
      this.sign.name = "Petrified passengers";
      const g = new BufferGeometry(), indices = [], normals = [];
      for (let i = 0; i < this.points.count; i += 4) {
        indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
        for (let j = 0; j < 4; j++) normals.push(0, 0, 1);
      }
      g.setAttribute("position", this.points);
      g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
      g.setIndex(indices);
      this.digits = scene.clay(g, scene.paint(0.77));
      this.digits.paint.color.setRGB(1.8, 0.39, 0.045);
      this.sign.add(this.digits);
    }
    scene;
    sign;
    digits;
    points = new Float32BufferAttribute(new Float32Array(10 * 7 * 4 * 3), 3);
    last = -1;
    pulse = 0;
    update(origin, height, count, time, rescue) {
      const { sign, points, scene } = this;
      sign.visible = count > 0;
      if (!count) {
        this.last = 0;
        return;
      }
      if (this.last !== count) {
        if (count > this.last) this.pulse = time;
        this.last = count;
        const text = String(count), w = Math.min(10, 26 / text.length);
        let k = 0;
        for (let i = 0; i < text.length; i++) {
          const mask = masks[Number(text[i])];
          for (let j = 0; j < 7; j++) {
            if (!(mask & 1 << j)) continue;
            const [x, y, span, h] = bars[j];
            const mid = 6 + (i - (text.length - 1) / 2 + x / 10) * w, half = span * w / 20;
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
      sign.translateZ(5.8);
      sign.scale.setScalar(pixel * (1 + 0.19 * Math.max(0, 1 - (time - this.pulse) / 0.27)));
    }
  };

  // src/lte/eventClass/volcano-evacuation/Molten.ts
  var hot = new Color(16757820);
  var warm = new Color(16743454);
  var deep = new Color(15222286);
  var rim = new Color(11020810);
  var mixed = new Color();
  function paint(colors, i, a, b, k) {
    mixed.copy(a).lerp(b, Math.min(1, Math.max(0, k)));
    colors[3 * i] = mixed.r;
    colors[3 * i + 1] = mixed.g;
    colors[3 * i + 2] = mixed.b;
  }
  var rings = [
    [0, 0.068],
    [0.3, 0.066],
    [0.58, 0.06],
    [0.8, 0.048],
    [0.93, 0.03],
    [1, 8e-3]
  ];
  var sides2 = 36;
  var Pool = class {
    constructor(scene, radius) {
      this.radius = radius;
      const grid = rings.map(
        ([r]) => Array.from({ length: sides2 }, (_, i) => {
          const a = i / sides2 * Math.PI * 2;
          return [Math.cos(a) * r, 0, Math.sin(a) * r, 16742940];
        })
      );
      this.part = new Shapes().strip(grid, true).part(scene, false);
      this.position = this.part.geometry.getAttribute("position");
      this.color = this.part.geometry.getAttribute("color");
    }
    radius;
    part;
    position;
    color;
    /** `clock` advances only while the lava is liquid, so the shape freezes as it sets. */
    update(clock) {
      const p = this.position.array, c = this.color.array;
      for (let i = 0; i < sides2; i++) {
        const a = i / sides2 * Math.PI * 2;
        const edge = this.radius * (1 + 0.075 * Math.sin(3 * a + 1.3 * clock) + 0.05 * Math.sin(5 * a - 2.1 * clock + 1) + 0.03 * Math.sin(8 * a + 3.3 * clock));
        const cos = Math.cos(a), sin = Math.sin(a);
        for (let j = 0; j < rings.length; j++) {
          const [r, h] = rings[j];
          const n = j * sides2 + i;
          const swell = 1 + 0.12 * Math.sin(2.6 * clock - 5 * r + a) * (1 - r);
          p[3 * n] = cos * r * edge;
          p[3 * n + 1] = h * swell;
          p[3 * n + 2] = sin * r * edge;
          const band = 0.5 + 0.5 * Math.sin(r * 7 - clock * 2.4 + 1.4 * Math.sin(2 * a + 0.6 * clock));
          if (r < 0.65) paint(c, n, warm, hot, 0.45 + 0.55 * band * (1 - r));
          else if (r < 0.95) paint(c, n, deep, warm, 0.25 + 0.55 * band);
          else paint(c, n, rim, deep, 0.25 * band);
        }
      }
      this.position.needsUpdate = this.color.needsUpdate = true;
      this.part.geometry.computeVertexNormals();
      this.part.needsUpdate = true;
    }
  };

  // src/lte/eventClass/volcano-evacuation/Eruption.ts
  function lavaBomb() {
    const core = new Shapes().oval(16748818, 0, 0, 0, 0.632, 0.683, 0.648, 13);
    for (let i = 0; i < 11; i++) {
      const y = (i + 0.5) * 2 / 11 - 1, yaw = 2.4 * i;
      const crust = new Shapes().turn(
        [
          [0.49, 0.352, 16729860],
          [0.62, 0.319, 15087620],
          [0.669, 0.248, 7480100],
          [0.719, 0.134, 4727850],
          [0.73, 0, 6960432]
        ],
        6
      );
      core.mount(crust, 0, 0, 0, yaw, Math.acos(y));
    }
    return core;
  }
  var Eruption = class {
    body;
    drops;
    mark;
    pool;
    origin = new Vector3();
    previous = -1;
    constructor(scene) {
      this.body = lavaBomb().part(scene, false);
      this.body.name = "Molten boulder";
      this.body.paint.color.setRGB(1.62, 1.26, 1);
      this.pool = new Pool(scene, trapRadius);
      this.pool.part.name = "Lava impact";
      this.mark = new Shapes().turn(
        [
          [0.031, 0.72, 16759879],
          [0.032, 0.81, 16769892],
          [0.032, 0.918, 16605460],
          [0.021, 1, 14108185]
        ],
        22
      ).part(scene, false);
      this.mark.name = "Impact ring";
      this.drops = Array.from({ length: 9 }, (_, i) => {
        const drop = new Shapes().turn(
          [
            [-1.68, 0, 16268809],
            [-0.31, 0.67, 16740108],
            [0.34, 0.84, 16753177],
            [0.86, 0.52, 16763977],
            [1, 0, 16772506]
          ],
          7
        ).part(scene, false);
        drop.paint.color.setRGB(1.7, 1.28, 1);
        return { drop, a: i * 2.4, size: 0.08 + 0.039 * (i % 4) };
      });
      this.hide();
    }
    hide() {
      this.body.visible = this.pool.part.visible = this.mark.visible = false;
      for (const { drop } of this.drops) drop.visible = false;
    }
    // Ballistic arc in world space. Vertical velocity turns down sharply
    // before impact, with progressively older drops tracing the same parabola.
    arc(position, u, x, z) {
      const start2 = this.origin;
      position.set(
        start2.x + (x - start2.x) * u,
        start2.y * (1 - u) + 0.26 * u + 13.4 * u * (1 - u),
        start2.z + (z - start2.z) * u
      );
    }
    update(s, crater) {
      const t = s.spill;
      if (t < 0 || t >= spill.stone + 0.23) {
        if (this.previous >= 0) this.hide();
        this.previous = -1;
        return;
      }
      if (t <= spill.launch || this.previous < 0 || t < this.previous) this.origin.copy(crater);
      this.previous = t;
      const { body, mark, pool } = this;
      const u = (t - spill.launch) / (spill.open - spill.launch);
      const age = t - spill.open;
      const { x, z } = s;
      body.visible = u >= 0 && age < 0.11;
      if (body.visible) {
        this.arc(body.position, Math.min(u, 1), x, z);
        const squash = ease(age / 0.11);
        const size = (0.66 + 0.42 * ease(u / 0.19)) * (1 - squash);
        body.scale.set(size, size * (1 + 0.27 * u * u), size);
        body.rotation.set(u * 4.2, u * 5.19, u * 2.17);
      }
      mark.visible = u > 0.24 && age < 0.29;
      if (mark.visible) {
        mark.position.set(x, 0, z);
        const radius = age < 0 ? 0.41 + 0.8 * ease((u - 0.24) / 0.76) : 1.21 + 0.39 * ease(age / 0.29);
        mark.scale.set(radius, 1 - ease(age / 0.29), radius);
      }
      for (let i = 0; i < this.drops.length; i++) {
        const { drop, a, size } = this.drops[i];
        const tail = u - (0.039 + i * 0.021);
        if (age < 0) {
          drop.visible = tail > 0;
          if (!drop.visible) continue;
          this.arc(drop.position, tail, x, z);
          const width = 0.17 + i * 0.046;
          drop.position.x += width * Math.cos(a);
          drop.position.z += width * Math.sin(a);
          drop.scale.setScalar(size * (1.42 - 0.065 * i));
          const vy = 13.4 * (1 - 2 * tail) + 0.26 - this.origin.y;
          drop.rotation.set(
            Math.atan2(Math.hypot(x - this.origin.x, z - this.origin.z), vy),
            Math.atan2(x - this.origin.x, z - this.origin.z),
            0,
            "YXZ"
          );
        } else {
          const k = age / (0.47 + 0.08 * (i % 4));
          drop.visible = k < 1;
          if (!drop.visible) continue;
          const d = 0.12 + (1.01 + 0.19 * (i % 3)) * k;
          drop.position.set(x + Math.cos(a) * d, 0.09 + (4.8 + 1.35 * (i % 4)) * k * (1 - k), z + Math.sin(a) * d);
          drop.rotation.set(0.47 + 2.38 * k, Math.PI / 2 - a, 0, "YXZ");
          drop.scale.setScalar(size * 1.41 * (1 - ease((k - 0.55) / 0.45)));
        }
      }
      pool.part.visible = age >= 0;
      if (!pool.part.visible) return;
      const cool = ease((t - spill.set) / (spill.stone - spill.set));
      const fade = ease((t - spill.stone + 0.1) / 0.33);
      pool.part.position.set(x, 0.019, z);
      const scale = (0.4 + 0.6 * ease(age / 0.14) + 0.09 * Math.sin(16 * age) * Math.exp(-4 * age)) * (1 - fade);
      pool.part.scale.set(scale, 1 - fade, scale);
      pool.part.paint.color.setRGB(1.7 - 1.38 * cool, 1.36 - 1.12 * cool, 1 - 0.8 * cool);
      pool.update(Math.min(age, spill.set - spill.open));
    }
  };

  // src/lte/eventClass/volcano-evacuation/Petrified.ts
  var visibleLimit = 512;
  function templates(scene) {
    const live = [];
    let walker, shadow2;
    scene.root.parent.traverse((node) => {
      if (!(node instanceof Mesh) || !(node.material instanceof MeshBasicNodeMaterial)) return;
      const batch = node;
      const g = batch.geometry;
      if (!g.isInstancedBufferGeometry || !g.hasAttribute("personPlacement")) return;
      const street = g.hasAttribute("streetStride");
      if (g.hasAttribute("headCorner") && !g.hasAttribute("personTilt")) {
        live.push({ batch, arrivals: new Uint32Array(0), count: 0 });
        if (street) walker = batch;
      } else if (street && batch.material.map && batch.material.transparent) shadow2 = batch;
    });
    if (!walker || !shadow2) throw Error("Volcano requires the street walker and contact shadow");
    return { walker, shadow: shadow2, live };
  }
  function copyBatch(scene, template, name) {
    const mesh = new Mesh(template.geometry.clone(), template.material.clone());
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.geometry.instanceCount = 0;
    scene.root.add(mesh);
    return mesh;
  }
  var Petrified = class {
    constructor(scene) {
      this.scene = scene;
      const { walker, shadow: shadow2, live } = templates(scene);
      this.live = live;
      this.body = copyBatch(scene, walker, "Petrified walkers");
      this.shadow = copyBatch(scene, shadow2, "Petrified shadows");
      const material = this.body.material;
      const returning = TSL.varying(TSL.attribute("streetStride", "vec4").z.add(0.75).mul(-4));
      const tint = TSL.mix(TSL.color(13093325), TSL.color(material.color.clone()), returning);
      material.color.setHex(16777215);
      material.colorNode = material.colorNode.mul(tint);
      if (material.depthNode)
        material.depthNode = material.depthNode.sub(
          TSL.float(0.42).div(TSL.cameraFar.sub(TSL.cameraNear))
        );
      const stream = (key) => {
        const attr = this.body.geometry.getAttribute(key);
        Object.assign(attr, { array: new Float32Array(visibleLimit * 4), count: visibleLimit });
        this.shadow.geometry.setAttribute(key, attr);
        return attr;
      };
      this.placement = stream("personPlacement");
      this.motion = stream("personGait");
      this.stride = stream("streetStride");
    }
    scene;
    body;
    shadow;
    live;
    placement;
    motion;
    stride;
    // The hit API gives us a point. On impact,
    // sample the closest drawn stride from either pavement representation.
    // Offscreen riders have no rendered sample, so give them a stride toward the door.
    snapshot(x, z, seed) {
      const { approachAxis } = this.scene;
      const pose = { x, z, yaw: Math.atan2(approachAxis.x, approachAxis.z), phase: seed * 2.4 + 1.25 };
      this.sample(pose);
      return pose;
    }
    // All thawing figures match against the same live frame. Keep eligible
    // rows in draw order so equal-distance matches still use the first walker.
    prepareReturns() {
      for (const source of this.live) {
        const g = source.batch.geometry;
        const packed = g.getAttribute("streetStride");
        const gait = g.getAttribute("personGait");
        if (source.arrivals.length < g.instanceCount) source.arrivals = new Uint32Array(gait.count);
        let count = 0;
        for (let i = 0; i < g.instanceCount; i++) {
          if (packed ? packed.getZ(i) < 0 : gait.getW(i) >= 1) continue;
          source.arrivals[count++] = i;
        }
        source.count = count;
      }
    }
    sample(pose, returning = false) {
      const { gate } = this.scene, { x, z } = pose;
      const px = x - gate.offsetX, pz = z - gate.offsetZ;
      let best = 0.24 ** 2;
      for (const { batch, arrivals, count } of this.live) {
        const g = batch.geometry;
        const path = g.getAttribute("personPlacement"), gait = g.getAttribute("personGait");
        const packed = g.getAttribute("streetStride");
        const length = returning ? count : g.instanceCount;
        for (let row = 0; row < length; row++) {
          const i = returning ? arrivals[row] : row;
          const dx = path.getX(i) - px, dz = path.getY(i) - pz;
          const d = dx * dx + dz * dz;
          if (d >= best) continue;
          if (returning) {
            pose.x = path.getX(i) + gate.offsetX;
            pose.z = path.getY(i) + gate.offsetZ;
          }
          best = d;
          pose.yaw = packed ? gait.getX(i) : path.getZ(i);
          pose.phase = packed ? gait.getZ(i) : Math.asin(Math.max(-1, Math.min(1, gait.getX(i))));
        }
      }
    }
    write(index, pose, age = 0) {
      if (age > 0) this.sample(pose, true);
      const { x, z, yaw, phase } = pose;
      this.placement.setXYZW(index, x, z, x, z);
      this.motion.setXYZW(index, yaw, 0, phase, 0);
      this.stride.setXYZW(index, 1, 1, -0.75 - 0.25 * ease(age / 0.4), 0);
    }
    show(count) {
      this.body.visible = this.shadow.visible = count > 0;
      this.body.geometry.instanceCount = this.shadow.geometry.instanceCount = count;
      if (!count) return;
      for (const attr of [this.placement, this.motion, this.stride]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, 4 * count);
        attr.needsUpdate = true;
      }
    }
  };

  // src/lte/eventClass/volcano-evacuation/Trap.ts
  var angleUnit = 2 * Math.PI / 256;
  function encode(p) {
    const x = Math.round(p.x * 256) + 32768, z = Math.round(p.z * 256) + 32768;
    const yaw = Math.round(p.yaw / angleUnit) & 255;
    const phase = Math.round(p.phase / angleUnit) & 255;
    return (x * 65536 + z) * 65536 + yaw * 256 + phase;
  }
  function decode(code) {
    return {
      x: (Math.floor(code / 2 ** 32) - 32768) / 256,
      z: ((code >>> 16) - 32768) / 256,
      yaw: (code >> 8 & 255) * angleUnit,
      phase: (code & 255) * angleUnit
    };
  }
  var savedPose = (i, j) => "ice" + i + "_" + j;
  var Trap = class {
    road;
    bounds = new Box3();
    state;
    eruption;
    crowd;
    groups = sites.map(() => []);
    returning = [];
    display;
    center = new Vector3();
    badgeOffset = new Vector3();
    visible = 0;
    drawn = -1;
    constructor(ctx) {
      const { scene, gameplay } = ctx;
      this.road = standingRoom(ctx);
      this.state = gameplay.state;
      const { x, z } = scene.approachAxis;
      this.badgeOffset.set(2.32 * x + coneShift * z, 0, 2.32 * z - coneShift * x);
      this.eruption = new Eruption(scene);
      this.crowd = new Petrified(scene);
      this.display = new Display(scene);
    }
    hit(ray) {
      for (const group of this.groups)
        for (const p of group) {
          this.center.set(p.x, 0.68, p.z);
          if (ray.ray.distanceSqToPoint(this.center) < 0.54 ** 2) return true;
        }
      return false;
    }
    // Ordinary traffic can cross a previous impact again. Keep the first
    // person still and give a subsequent one the nearest empty shoulder space.
    occupied(x, z) {
      for (const group of this.groups)
        for (const p of group) {
          if ((p.x - x) ** 2 + (p.z - z) ** 2 < 0.45 ** 2) return true;
        }
      return false;
    }
    keep(index, pose) {
      this.road.reserve(pose.x, pose.z);
      this.bounds.expandByPoint(this.center.set(pose.x, 0, pose.z));
      this.groups[index].push(pose);
      this.visible++;
    }
    freeze(index, x, z) {
      if (this.visible >= visibleLimit) return;
      const pose = this.crowd.snapshot(x, z, this.visible);
      const group = this.groups[index];
      const s = this.state;
      if (this.occupied(x, z)) {
        const point = this.road.nearby(x, z);
        if (point) {
          pose.x = point.x;
          pose.z = point.z;
        }
      }
      s[savedPose(index, group.length)] = encode(pose);
      this.keep(index, pose);
    }
    restore() {
      const s = this.state;
      for (const [i, site] of sites.entries()) {
        for (let j = 0; j < s[site.total] && this.visible < visibleLimit; j++) {
          const code = s[savedPose(i, j)];
          if (code === void 0) break;
          this.keep(i, decode(code));
        }
      }
      if (this.visible) return;
      for (const [i, site] of sites.entries()) {
        while (this.groups[i].length < s[site.total] && this.visible < visibleLimit) this.freeze(i, s[site.x], s[site.z]);
      }
    }
    next(index) {
      const group = this.groups[index];
      if (this.state[sites[index].total] > group.length && group.length) {
        return group[this.state.returned % group.length];
      }
      return group[group.length - 1];
    }
    thaw(index) {
      const group = this.groups[index];
      if (group.length <= this.state[sites[index].total]) return;
      this.returning.push({ pose: group.pop(), start: this.state.time });
      this.visible--;
      delete this.state[savedPose(index, group.length)];
    }
    update(crater, origin) {
      const s = this.state;
      this.eruption.update(s, crater);
      if (!s.captured && s.rescue < 0 && !this.bounds.isEmpty()) {
        this.road.clear();
        this.bounds.makeEmpty();
      }
      if (this.drawn !== s.captured || this.returning.length) {
        if (this.drawn <= 0 && !this.visible && s.captured) this.restore();
        let row = 0;
        for (const group of this.groups) for (const p of group) this.crowd.write(row++, p);
        while (this.returning.length && s.time - this.returning[0].start >= 0.58) this.returning.shift();
        if (this.returning.length) this.crowd.prepareReturns();
        for (const { pose, start: start2 } of this.returning) this.crowd.write(row++, pose, s.time - start2);
        this.crowd.show(row);
        this.drawn = s.captured;
      }
      this.center.copy(origin).add(this.badgeOffset);
      this.display.update(this.center, 0.55, s.captured, s.time, s.rescue >= 0);
    }
  };

  // src/lte/eventClass/volcano-evacuation/index.ts
  function createEvent(ctx) {
    const { gameplay, scene } = ctx;
    const { monster, stations, plain, airlift, trap } = scene.buildParts(() => {
      const plain2 = new Plain(ctx);
      const stations2 = new Stations(scene, (slot) => ctx.read.stations[slot].state === "locked");
      const monster2 = new Monster(scene);
      const { x, z } = monster2.root.position;
      return { monster: monster2, stations: stations2, plain: plain2, airlift: new Airlift(scene, x, z), trap: new Trap(ctx) };
    });
    const encounter = createEncounter(ctx, trap, (ray) => trap.hit(ray) || monster.hit(ray));
    let framed = false;
    function draw() {
      const s = gameplay.state;
      const t = s.rescue;
      monster.pose(s);
      trap.update(monster.crater, monster.root.position);
      const shot = windowed(t, 0, 1.22, 6.65, 8.2);
      if (shot || framed) {
        const { min, max } = trap.bounds;
        const minX = Math.min(monster.root.position.x, min.x);
        const maxX = Math.max(monster.root.position.x, max.x);
        const minZ = Math.min(monster.root.position.z, min.z);
        const maxZ = Math.max(monster.root.position.z, max.z);
        const pan = ease((t - 2.61) / 1.13);
        const x = monster.root.position.x + ((minX + maxX) / 2 - monster.root.position.x) * pan;
        const z = monster.root.position.z + ((minZ + maxZ) / 2 - monster.root.position.z) * pan;
        const aspect = scene.camera.projectionMatrix.elements[5] / scene.camera.projectionMatrix.elements[0];
        const settle = ease((t - 3.6) / 1.95);
        const span = Math.max(16.5, (8.63 + pan * Math.max(0, Math.hypot(maxX - minX, maxZ - minZ) - 3.6)) / aspect);
        scene.frame(x, z, shot, span, 0.62 + settle * 0.3, -0.26, 3.46 - 2.42 * settle);
        framed = shot > 0;
      }
      plain.update(s.time);
      stations.update(s.time);
      airlift.setOrigin(monster.root.position.x, monster.root.position.z);
      airlift.update(t, monster.crater);
    }
    function start2() {
      encounter.resume();
      draw();
    }
    let disposed = false;
    const ready = Promise.all([monster.attach(ctx.asset("monster")), plain.ready]).then(() => {
      if (!disposed) draw();
    });
    return {
      ready,
      audioPreviews: sounds,
      onStart: start2,
      onResume: start2,
      update(dt) {
        encounter.update(dt);
        draw();
      },
      onEnd() {
        gameplay.passengers.onArrival(null);
        gameplay.offer();
      },
      dispose() {
        disposed = true;
        monster.dispose();
        gameplay.passengers.onArrival(null);
        airlift.dispose();
        stations.dispose();
        plain.dispose();
      }
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior;
}
export function bind(host) { return packageExports(host).createEvent; }