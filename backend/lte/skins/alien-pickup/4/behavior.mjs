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

  // src/lte/eventClass/alien-pickup/index.ts
  var index_exports = {};
  __export(index_exports, {
    createEvent: () => createEvent
  });

  // event-host:three/webgpu
  var { AnimationMixer, Bone, Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Frustum, Group, LinearFilter, LoopOnce, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardMaterial, SkinnedMesh, SphereGeometry, TSL, Vector3 } = host["three/webgpu"];

  // src/lte/eventClass/alien-pickup/Shapes.ts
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
    box(color, x, y, z, w, h, d, roll = 0, pitch = 0) {
      return this.add(new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).translate(x, y, z), color);
    }
    oval(color, x, y, z, rx, ry, rz, sides = 12, pitch = 0) {
      return this.add(new SphereGeometry(1, sides, 8).scale(rx, ry, rz).rotateX(pitch).translate(x, y, z), color);
    }
    part(scene) {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
      g.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
      g.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
      g.setIndex(this.indices);
      return scene.clay(g, scene.paint(0.84));
    }
  };

  // src/lte/eventClass/alien-pickup/Airfield.ts
  var ivory = 16184046;
  var stone = 12171198;
  var glass = 4346730;
  var coral = 16738384;
  var mint = 5097404;
  var mango = 16755769;
  function dish() {
    return new Shapes().oval(stone, 0, 0.19, 0, 1, 0.22, 1, 20).box(ivory, 0, 0.54, 0, 0.45, 0.86, 0.45).oval(8881044, 0, 1, 0, 0.96, 0.33, 0.96, 24, -0.56).oval(coral, 0, 1.14, -0.09, 1, 0.16, 1, 24, -0.56).oval(ivory, 0, 1.53, -0.34, 0.074, 0.56, 0.074, 8, -0.56).oval(coral, 0, 2.01, -0.64, 0.14, 0.14, 0.14);
  }
  function rocketBus() {
    const s = new Shapes().box(mint, 0, 0.81, 0, 3.94, 1.02, 1.28).oval(mint, -1.86, 0.84, 0, 0.46, 0.59, 0.65).oval(glass, -1.92, 1, 0, 0.44, 0.38, 0.61).oval(mint, 0, 1.42, 0, 2.15, 0.2, 0.73, 20).box(ivory, 0.23, 1.61, 0, 1.68, 0.04, 0.48).box(glass, 0.23, 1.64, 0, 1.48, 0.04, 0.33).box(ivory, 0, 0.63, 0, 4, 0.12, 1.32);
    for (const side of [-1, 1]) {
      for (const x of [-1.57, -0.94, -0.31, 0.32, 0.95, 1.58]) s.box(glass, x, 1.06, 0.64 * side, 0.55, 0.56, 0.04);
      for (const x of [-1.37, 1.34])
        s.oval(glass, x, 0.35, 0.57 * side, 0.34, 0.34, 0.17).oval(ivory, x, 0.35, 0.71 * side, 0.17, 0.17, 0.05);
      s.box(coral, 1.88, 1.41, 0.55 * side, 0.72, 0.65, 0.16, -0.55).oval(
        16771214,
        -2.23,
        0.71,
        0.35 * side,
        0.095,
        0.11,
        0.11
      );
    }
    return s;
  }
  function pod() {
    const s = new Shapes().oval(ivory, 0, 0.75, 0, 2.01, -0.64, 0.81, 20).oval(glass, -0.72, 1.07, 0, 0.86, 0.56, 0.68, 20).oval(coral, 0.13, 1.53, 0, 0.22, 0.2, 0.22).box(coral, 0.73, 1.42, 0, 0.56, 0.072, 0.15).box(coral, 0.73, 1.42, 0, 0.15, 0.072, 0.56);
    for (const side of [-1, 1]) {
      s.oval(coral, 0, 0.35, 0.74 * side, 1.29, 0.29, 0.24).box(coral, 0.52, 0.97, 0.724 * side, 0.59, 0.16, 0.07).box(coral, 0.52, 0.97, 0.724 * side, 0.16, 0.59, 0.07);
    }
    return s;
  }
  function express() {
    const s = new Shapes();
    for (const x of [-3, -0.02]) {
      s.box(ivory, x, 1, 0, 2.85, 1.25, 1.19).box(mango, x, 1.766, 0, 2.2, 0.055, 0.16).oval(ivory, x, 1.59, 0, 1.55, 0.2, 0.68, 16).box(mango, x, 0.53, 0, 2.87, 0.27, 1.22).box(glass, x, 0.24, 0, 2.69, 0.33, 0.8);
      for (let i = -2; i <= 2; i++) s.box(glass, x + i * 0.55, 1.17, 0, 0.45, 0.55, 1.21);
    }
    return s.oval(ivory, 1.25, 0.9, 0, 1.42, 0.63, 0.63, 20).oval(glass, 1.49, 1.21, 0, 0.86, 0.43, 0.57, 18).oval(mango, 1.47, 0.64, 0, 1.18, 0.29, 0.64, 18).oval(ivory, -4.4, 0.98, 0, 0.65, 0.67, 0.59);
  }
  function hovercraft() {
    const s = new Shapes().oval(glass, 0, 0.24, 0, 1.78, 0.31, 0.84, 20).oval(mint, 0, 0.49, 0, 1.67, 0.37, 0.79, 20).oval(glass, -0.49, 0.79, 0, 0.97, 0.59, 0.67, 18).oval(ivory, -0.39, 1.24, 0, 0.87, 0.13, 0.69, 16);
    for (const side of [-1, 1])
      s.oval(mango, 1.04, 0.98, side * 0.46, 0.28, 0.53, 0.49).oval(glass, 1.21, 0.98, side * 0.46, 0.18, 0.39, 0.37).oval(ivory, 1.38, 0.98, side * 0.46, 0.07, 0.12, 0.12);
    return s;
  }
  var fleet = [
    ["City bus", rocketBus, -0.72],
    ["Rescue ambulance", pod, 0],
    ["Local locomotive and coach", express, 0],
    ["Passenger ferry", hovercraft, 0.2]
  ];
  var Airfield = class {
    restore = [];
    follow = [];
    radar;
    constructor(ctx) {
      const { scene } = ctx;
      const root = scene.root.parent;
      const subway = root.getObjectByName("Subway masonry").parent;
      this.radar = dish().part(scene);
      this.attach(this.radar, subway, new Matrix4().makeTranslation(0.21, 0, 2.09));
      for (const [i, [name, build, parked]] of fleet.entries()) {
        const service = root.getObjectByName(name);
        const stop = service.parent;
        const body = build().part(scene);
        for (const child of service.children) {
          if (!child.visible || !("paint" in child || child.children.length)) continue;
          this.restore.push(child);
          child.visible = false;
        }
        const dock = new Matrix4().makeTranslation(parked, 0, 0);
        body.matrixAutoUpdate = false;
        this.follow.push(() => {
          const locked = ctx.read.stations[i + 1].state === "locked";
          body.visible = locked || service.visible;
          if (!body.visible) return;
          const parent = locked ? stop : service;
          parent.updateWorldMatrix(true, false);
          body.matrix.copy(parent.matrixWorld);
          if (locked) body.matrix.multiply(dock);
          body.matrixWorldNeedsUpdate = true;
          body.paint.color.setHex(locked ? 13157837 : 16777215);
        });
        if (name === "City bus") {
          const shelter = new Shapes().oval(stone, -0.09, 1.48, 1.85, 1.08, 0.11, 0.45, 18).box(ivory, -0.81, 0.74, 2.01, 0.08, 1.48, 0.08).box(ivory, 0.63, 0.74, 2.01, 0.08, 1.48, 0.08);
          this.attach(shelter.part(scene), stop, new Matrix4());
        }
        if (name === "Rescue ambulance") {
          const hangar = new Shapes();
          for (let j = 0; j < 17; j++) {
            const a = j * Math.PI / 16;
            hangar.box(stone, 0, 1.72 * Math.sin(a), 1.28 * Math.cos(a), 1.63, 0.38, 0.15, 0, -a).box(ivory, 0.81, 1.72 * Math.sin(a), 1.28 * Math.cos(a), 0.12, 0.38, 0.19, 0, -a);
          }
          this.attach(hangar.part(scene), stop, new Matrix4().makeTranslation(-2.35, 0.04, 0));
        }
      }
    }
    attach(part, parent, offset) {
      part.matrixAutoUpdate = false;
      this.follow.push(() => {
        parent.updateWorldMatrix(true, false);
        part.matrix.multiplyMatrices(parent.matrixWorld, offset);
        part.matrixWorldNeedsUpdate = true;
      });
    }
    update(age) {
      for (const pose of this.follow) pose();
      this.radar.matrix.multiply(this.turn.makeRotationY(0.65 * Math.sin(age * 0.82)));
    }
    turn = new Matrix4();
    dispose() {
      for (const part of this.restore) part.visible = true;
    }
  };

  // src/lte/eventClass/alien-pickup/PassengerDisplay.ts
  var digits = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
  var segments = [
    [0, 5, 6, 2],
    [3, 2.5, 2, 5],
    [3, -2.5, 2, 5],
    [0, -5, 6, 2],
    [-3, -2.5, 2, 5],
    [-3, 2.5, 2, 5],
    [0, 0, 6, 2]
  ];
  var PassengerDisplay = class {
    constructor(scene) {
      this.scene = scene;
      this.plate = new Shapes().box(3156037, 0, 0, 0, 44, 20, 1).oval(15986687, -13, 3, 1, 3.1, 3.1, 1).oval(15986687, -13, -3, 1, 4.4, 2.8, 1).part(scene);
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", this.positions);
      const indices = [], normals = [];
      for (let i = 0; i < this.positions.count; i += 4) {
        indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
        for (let j = 0; j < 4; j++) normals.push(0, 0, 1);
      }
      geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
      geometry.setIndex(indices);
      const paint = scene.paint(0.82);
      paint.color.setHex(14221170);
      this.lights = scene.clay(geometry, paint);
      this.plate.add(this.lights);
    }
    scene;
    plate;
    lights;
    positions = new Float32BufferAttribute(new Float32Array(10 * 7 * 4 * 3), 3);
    last = 0;
    pulse = 0;
    update(ship, count, time) {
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
            if (!(mask & 1 << j)) continue;
            const [x, y, w, h] = segments[j];
            const cx = 6 + (i - (text.length - 1) / 2 + x / 10) * width;
            const half = w * width / 20;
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
      plate.translateY(1.46 + pixel * 6);
      plate.translateZ(1.2);
      plate.scale.setScalar(pixel * (1 + 0.18 * Math.max(0, 1 - (time - this.pulse) / 0.28)));
    }
  };

  // src/lte/eventClass/alien-pickup/TractorBeam.ts
  function tractorBeam(scene) {
    const positions = [], colors = [], indices = [];
    const rings = [
      // radius, height, opacity
      [0, 0, 0.22],
      [0.9, 0, 0.3],
      [0.94, 0, 0.94],
      [1, 0, 0.94],
      [1.16, 0, 0],
      [1, 0, 0.1],
      [0.82, 0.25, 0.16],
      [0.32, 1, 0.5]
    ];
    const sides = 32;
    for (const [j, [r, h, alpha]] of rings.entries()) {
      for (let i = 0; i < sides; i++) {
        const a = 2 * Math.PI * i / sides;
        positions.push(Math.sin(a) * r, h, Math.cos(a) * r);
        colors.push(0.63 + h * 0.28, 1, 0.02 + h * 0.3, alpha);
        if (!j || j === 5) continue;
        const k = (j - 1) * sides + i, next = (j - 1) * sides + (i + 1) % sides;
        indices.push(k, next, k + sides, next, next + sides, k + sides);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 4));
    geometry.setIndex(indices);
    const material = new MeshBasicNodeMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true
    });
    material.outputNode = scene.output;
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = 5;
    scene.root.add(mesh);
    return mesh;
  }

  // src/lte/eventClass/alien-pickup/Saucer.ts
  var ink = 3617607;
  var green = 13303605;
  var clamp = (x) => Math.min(1, Math.max(0, x));
  var ease = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t));
  function spacecraft() {
    const s = new Shapes().oval(6771365, 0, -0.12, 0, 1.51, 0.29, 1.51, 32).oval(5323154, 0, -0.035, 0, 1.63, 0.25, 1.63, 32).oval(12755967, 0, 0.055, 0, 1.61, 0.26, 1.61, 32).oval(9595607, 0, 0.19, 0, 1.15, 0.31, 1.15, 28).oval(4405121, 0, 0.41, 0, 0.77, 0.15, 0.77, 24).oval(green, 0, -0.36, 0, 0.5, 0.09, 0.5, 20).oval(9231444, 0, 0.59, 0, 0.29, 0.33, 0.26).oval(10546514, 0, 0.99, 0, 0.52, 0.48, 0.46, 20);
    for (const side of [-1, 1]) {
      s.oval(ink, 0.206 * side, 1.02, 0.4, 0.114, 0.16, 0.078).oval(16777215, 0.206 * side - 0.02, 1.08, 0.47, 0.035, 0.035, 0.029, 8).oval(10546514, 0.39 * side, 0.55, 0.42, 0.12, 0.105, 0.125);
    }
    for (let i = 0; i < 10; i++) {
      const a = Math.PI * i / 5;
      s.oval(green, 1.32 * Math.sin(a), 0.18, 1.32 * Math.cos(a), 0.152, 0.096, 0.152, 10);
    }
    return s;
  }
  function decoy() {
    const white = 16775921;
    const s = new Shapes().oval(white, 0, 0, 0, 0.84, 0.6, 0.62, 20).oval(ink, 0.24, 0.31, 0.08, 0.42, 0.33, 0.57).oval(ink, -0.57, -0.03, 0, 0.32, 0.46, 0.49).oval(white, -0.65, 0.14, 0.39, 0.56, 0.52, 0.5, 18).oval(16749481, -0.72, -0.03, 0.79, 0.51, 0.29, 0.27, 16);
    for (const side of [-1, 1]) {
      s.oval(ink, -0.66 + side * 0.5, 0.45, 0.38, 0.23, 0.12, 0.14).oval(16763765, -0.66 + side * 0.29, 0.61, 0.37, 0.09, 0.17, 0.09).oval(ink, -0.69 + side * 0.225, 0.28, 0.812, 0.068, 0.084, 0.065).oval(10307934, -0.72 + side * 0.18, -0.01, 1.04, 0.061, 0.074, 0.032);
      for (const x of [-0.42, 0.44])
        s.oval(white, x, -0.47, side * 0.29, 0.15, 0.28, 0.15).oval(ink, x, -0.69, side * 0.29, 0.155, 0.128, 0.155);
    }
    return s;
  }
  function rider(scene) {
    const root = new Group();
    scene.root.add(root);
    root.add(
      new Shapes().oval(ink, 0, 0.21, 0, 0.188, 0.188, 0.188).oval(ink, 0, -0.04, 0, 0.12, 0.167, 0.089, 8).part(scene)
    );
    const limbs = [-1, 1].map((side) => {
      const arm = new Shapes().oval(ink, 0.109 * side, 0, 0, 0.135, 0.047, 0.049, 8).part(scene);
      const leg = new Shapes().oval(ink, 0, -0.091, 0, 0.054, 0.122, 0.057, 8).part(scene);
      arm.position.set(0.089 * side, 0.01, 0);
      leg.position.set(0.06 * side, -0.147, 0);
      root.add(arm, leg);
      return { side, arm, leg };
    });
    return {
      root,
      pose(t) {
        root.rotation.set(0.45 * Math.cos(t * 7), t * 3, 0.9 * Math.sin(t * 4));
        for (const { side, arm, leg } of limbs) {
          arm.rotation.z = side * 0.55 + 0.9 * Math.sin(t * 14);
          leg.rotation.x = side * 0.88 * Math.cos(t * 12);
        }
      }
    };
  }
  var Saucer = class {
    display;
    ship;
    cow;
    beam;
    riders;
    constructor(scene) {
      this.display = new PassengerDisplay(scene);
      this.ship = spacecraft().part(scene);
      this.cow = decoy().part(scene);
      this.beam = tractorBeam(scene);
      this.beam.matrixAutoUpdate = false;
      this.riders = Array.from({ length: 3 }, () => rider(scene));
    }
    hit(raycaster) {
      return this.ship.visible && raycaster.ray.distanceSqToPoint(this.ship.position) < 1.63 ** 2;
    }
    pose(s) {
      const { ship, cow, beam } = this;
      const { x, z, time, protectedLeft, escape } = s;
      const leaving = protectedLeft > 0;
      const visible = !leaving || escape < 3.93;
      ship.visible = visible;
      cow.visible = visible && leaving;
      beam.visible = visible && (!leaving || escape < 2.6);
      for (const r of this.riders) r.root.visible = false;
      this.display.update(ship, leaving ? s.rescued - s.returned : s.captured, time);
      if (!visible) return;
      const flee = leaving ? ease((escape - 2.56) / 1.37) : 0;
      const height = 4.24 + 0.14 * Math.sin(time * 2.5);
      const wobble = leaving ? ease((escape - 0.92) / 0.24) * Math.sin(escape * 17) : 0;
      const dx = 1.57, dz = -1.34;
      ship.position.set(x + dx + flee * 17, height + flee * 9, z + dz - flee * 6);
      ship.rotation.set(
        -0.29 + 0.06 * Math.sin(time * 2),
        -0.24 + 0.28 * Math.sin(time * 1.6),
        0.075 * Math.sin(time * 2.4) + wobble * 0.36
      );
      const power = leaving ? 1 - ease((escape - 2.34) / 0.26) : ease(s.time * 0.74);
      const radius = (s.lock > 0 || leaving ? 1.14 : 0.89 + 0.09 * Math.sin(time * 4)) * power;
      beam.matrix.set(radius, dx, 0, x, 0, height - 0.32, 0, 0.028, 0, dz, radius, z, 0, 0, 0, 1);
      beam.matrixWorldNeedsUpdate = true;
      beam.material.color.setHex(leaving && escape >= 1.02 ? 5439487 : 16777215);
      beam.material.opacity = power * (leaving || s.lock > 0 ? 1 : 0.78);
      if (leaving) {
        const lift = ease((escape - 0.18) / 0.91);
        cow.scale.setScalar(1.34 * ease(escape / 0.41) * (1 + 0.11 * Math.sin(escape * 15)));
        cow.position.copy(ship.position);
        cow.position.y -= height - 0.68 - lift * (height - 1.35);
        cow.position.x -= (dx - 0.47) * (1 - lift) + 0.48 * lift;
        cow.position.z -= dz * (1 - lift) - 1.03 * lift;
        cow.rotation.set(-0.62, 0.06, 2.12 * lift + wobble * 0.23);
      }
      for (let i = 0; i < 3; i++) {
        const r = this.riders[i];
        const t = s.time - s["pickup" + i];
        if (leaving) {
          const wave = Math.min(4, Math.max(0, Math.floor((escape - 0.93 - i * 0.13) / 0.74)));
          const fall = (escape - 0.93 - i * 0.13) / 0.74 - wave;
          if (wave * 3 + i >= s.rescued || fall < 0 || fall >= 1 || escape > 2.46) continue;
          r.root.position.set(
            x + (dx + 1.08) * (1 - fall) + (i - 1) * 0.68 * fall,
            height - 0.44 - (height - 0.79) * fall * fall,
            z + dz * (1 - fall) + 0.52 * fall
          );
          r.root.scale.setScalar(ease(fall * 4));
          r.pose(fall + i);
        } else {
          if (t < 0 || t >= 2.15) continue;
          const u = t / 2.15, a = 6 * u + i * 2.09;
          r.root.position.set(
            x + dx * u + Math.sin(a) * 0.52 * (1 - u),
            0.34 + u * (height - 0.62),
            z + dz * u + Math.cos(a) * 0.52 * (1 - u)
          );
          r.root.scale.setScalar(1.28 * (1 - ease((u - 0.74) / 0.26)));
          r.pose(t + i);
        }
        r.root.visible = true;
      }
    }
  };

  // src/lte/eventClass/alien-pickup/index.ts
  var sounds = {
    lock: [
      { waveform: "sine", fromHz: 360, toHz: 590, decayMs: 180, gain: 0.045, delayMs: 0 },
      { waveform: "sine", fromHz: 490, toHz: 820, decayMs: 220, gain: 0.037, delayMs: 145 }
    ],
    lift: [{ waveform: "triangle", fromHz: 215, toHz: 1240, attackMs: 70, decayMs: 520, gain: 0.033, delayMs: 0 }],
    decoy: [
      { waveform: "sine", fromHz: 135, toHz: 580, decayMs: 510, gain: 0.031, delayMs: 0 },
      { waveform: "triangle", fromHz: 360, toHz: 87, decayMs: 360, gain: 0.022, delayMs: 920 },
      { waveform: "sine", fromHz: 95, toHz: 164, decayMs: 500, gain: 0.036, delayMs: 1050 },
      { waveform: "sine", fromHz: 164, toHz: 72, decayMs: 450, gain: 0.036, delayMs: 1410 },
      { waveform: "triangle", fromHz: 172, toHz: 1170, attackMs: 90, decayMs: 820, gain: 0.021, delayMs: 1980 }
    ]
  };
  var passengersPerPickup = 8;
  var holds = ["hold0", "hold1", "hold2", "hold3", "hold4"];
  var rescueLine = "Free {count} passengers. Safe for 5 min.";
  function createEncounter(ctx, hitTest) {
    const { gameplay, scene, audio } = ctx;
    const { state: s } = gameplay;
    const { gate, approachAxis: axis } = scene;
    const target = { x: 0, z: 0 };
    let scanIn = 0;
    let tracking = false;
    function offer() {
      gameplay.offer({
        title: "Launch the decoy",
        description: rescueLine,
        count: {
          singular: "Free {count} passenger. Safe for 5 min.",
          other: rescueLine,
          value: () => s.captured,
          color: 6373051,
          bold: true
        },
        videoDismissed: "Finish the video to launch the decoy.",
        instance: s.round,
        useActionArt: true,
        icon: [],
        hitTest
      });
    }
    function patrolPoint() {
      const depth = gate.radius + 4.6 + 1.05 * Math.sin(s.time * 0.47);
      const side = 1.47 * Math.cos(0.53 * s.time);
      target.x = gate.offsetX + axis.x * depth + axis.z * side;
      target.z = gate.offsetZ + axis.z * depth - axis.x * side;
    }
    function resume() {
      if (!s.round) {
        Object.assign(s, {
          round: 1,
          time: 0,
          lock: 0,
          wait: 6,
          protectedLeft: 0,
          escape: 0,
          arrivals: 0,
          quota: 0,
          captured: 0,
          rescued: 0,
          returned: 0,
          pickup0: -10,
          pickup1: -10,
          pickup2: -10
        });
        patrolPoint();
        s.x = target.x;
        s.z = target.z;
      }
      gameplay.passengers.onArrival(() => {
        if (!s.protectedLeft && ++s.arrivals === passengersPerPickup) {
          s.arrivals = 0;
          s.quota++;
        }
        return null;
      });
      if (!s.protectedLeft && s.captured) offer();
    }
    function rescue() {
      s.protectedLeft = 300;
      s.escape = 0;
      s.rescued = s.captured;
      s.returned = s.captured = s.lock = s.quota = s.arrivals = 0;
      gameplay.offer();
      audio.play(sounds.decoy);
    }
    function release() {
      if (s.returned >= s.rescued || s.escape < 1.67) return;
      const waves = Math.min(7, 1 + Math.floor((s.escape - 1.67) / 0.13));
      let due = Math.min(96, Math.ceil(s.rescued * waves / 7) - s.returned);
      if (due <= 0) return;
      for (let slot = 0; slot < holds.length && due > 0; slot++) {
        const key = holds[slot];
        if (!s[key]) continue;
        const count = Math.min(s[key], due);
        const fare = ctx.read.stations[slot].ringsPerWalker;
        const unit = fare.compareToNumber(1) < 0 ? "1" : fare.toIntegerString();
        const spread = (s.returned % 3 - 1) * 0.68;
        const sent = gameplay.spawnWalkers(
          slot,
          count,
          unit,
          s.x + axis.z * spread + axis.x * 0.55,
          s.z - axis.x * spread + axis.z * 0.55
        );
        s[key] -= sent;
        s.returned += sent;
        due -= sent;
        if (sent < count) break;
      }
    }
    function move(dt) {
      s.wait = Math.max(0, s.wait - dt);
      scanIn -= dt;
      if (!s.quota || s.wait > 0 || gameplay.passengers.available <= 2) {
        tracking = false;
        scanIn = 0;
      } else if (scanIn <= 0) {
        scanIn = 0.12;
        target.x = s.x;
        target.z = s.z;
        tracking = gameplay.targetWalker(target, true);
        if ((target.x - gate.offsetX) * axis.x + (target.z - gate.offsetZ) * axis.z < gate.radius + 0.45)
          tracking = false;
      }
      if (!tracking) patrolPoint();
      const dx = target.x - s.x, dz = target.z - s.z;
      const distance = Math.hypot(dx, dz);
      const step = Math.min(1, dt * (tracking ? 4.7 : 1.56) / Math.max(1e-3, distance));
      s.x += dx * step;
      s.z += dz * step;
      if (tracking && distance < 1.03) {
        s.lock = 3.6;
        s.next = 0.22;
        s.attempt = 0;
        audio.play(sounds.lock);
      }
    }
    const before = new Array(holds.length);
    function abduct(dt) {
      s.lock = Math.max(0, s.lock - dt);
      if (s.attempt < 3) s.next -= dt;
      if (s.attempt < 3 && s.next <= 0) {
        const i = s.attempt++;
        s.next += 0.54;
        const limit = Math.min(Math.ceil(s.quota / (3 - i)), gameplay.passengers.available - 2);
        if (limit > 0) {
          const stations = ctx.read.stations;
          for (let j = 0; j < holds.length; j++) before[j] = stations[j].unpaidWalkers;
          const hits = gameplay.hitWalkers(s.x, s.z, s.x, s.z, 1.14, limit);
          if (hits) {
            const after = ctx.read.stations;
            for (let j = 0; j < holds.length; j++) {
              const key = holds[j];
              s[key] = (s[key] ?? 0) + before[j] - after[j].unpaidWalkers;
            }
            s["pickup" + i] = s.time;
            s.quota -= hits;
            s.captured += hits;
            if (s.captured === hits) offer();
            audio.play(sounds.lift);
          }
        }
      }
      if (!s.lock) {
        s.quota = 0;
        s.wait = 4;
      }
    }
    return {
      resume,
      update(seconds) {
        if (!s.protectedLeft && gameplay.takeAction()) rescue();
        while (seconds > 0) {
          if (s.protectedLeft > 0) {
            const dt = Math.min(seconds, s.protectedLeft);
            s.escape += dt;
            s.time += dt;
            seconds -= dt;
            s.protectedLeft -= dt;
            release();
            if (!s.protectedLeft && s.returned < s.rescued) {
              s.protectedLeft = 0.1;
              break;
            }
            if (!s.protectedLeft) {
              s.round++;
              s.time = 0;
              s.pickup0 = s.pickup1 = s.pickup2 = -10;
              s.wait = 6;
              patrolPoint();
              s.x = target.x;
              s.z = target.z;
            }
          } else {
            const dt = Math.min(0.1, seconds);
            s.time += dt;
            if (s.lock > 0) abduct(dt);
            else move(dt);
            seconds -= dt;
          }
        }
      }
    };
  }
  function createEvent(ctx) {
    const { saucer, airfield } = ctx.scene.buildParts(() => ({
      saucer: new Saucer(ctx.scene),
      airfield: new Airfield(ctx)
    }));
    const encounter = createEncounter(ctx, (ray) => saucer.hit(ray));
    function draw() {
      const { state } = ctx.gameplay;
      airfield.update(state.time);
      saucer.pose(state);
    }
    function start() {
      encounter.resume();
      draw();
    }
    return {
      audioPreviews: sounds,
      onStart: start,
      onResume: start,
      update(dt) {
        encounter.update(dt);
        draw();
      },
      onEnd() {
        ctx.gameplay.passengers.onArrival(null);
        ctx.gameplay.offer();
      },
      dispose() {
        ctx.gameplay.passengers.onArrival(null);
        airfield.dispose();
      }
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior;
}
export function bind(host) { return packageExports(host).createEvent; }