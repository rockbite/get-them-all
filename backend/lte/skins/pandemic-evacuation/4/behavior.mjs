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

  // src/lte/eventClass/pandemic-evacuation/index.ts
  var index_exports = {};
  __export(index_exports, {
    createEvent: () => createEvent,
    validateConfig: () => validateConfig
  });

  // event-host:three/addons/loaders/GLTFLoader.js
  var { GLTFLoader } = host["three/addons/loaders/GLTFLoader.js"];

  // event-host:three/webgpu
  var { AnimationMixer, Bone, Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Frustum, Group, LinearFilter, LoopOnce, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardMaterial, SkinnedMesh, SphereGeometry, TSL, Vector3 } = host["three/webgpu"];

  // src/lte/eventClass/pandemic-evacuation/Medicine.ts
  var sprayStart = 1.35;
  var impact = 2;
  var sprayEnd = 3.38;
  var vertical = new Vector3(0, 1, 0);
  var descent = impact - sprayStart;
  var clouds = 42;
  var specks = 118;
  var ground = 54;
  var crosses = 14;
  var particles = clouds + specks;
  var quads = 1 + 2 * particles + ground + 4 * crosses;
  var clamp = (n) => Math.max(0, Math.min(1, n));
  function positionAt(t, out) {
    const along = (t - sprayStart) / (sprayEnd - sprayStart) - 0.5;
    return out.set(-4.55 * along, 5.45 + 0.11 * Math.sin(t * 4.3), -0.47 + 1.08 * along);
  }
  var samples = Array.from({ length: particles }, (_, i) => {
    const angle = i * 2.39996;
    const r = Math.sqrt(i * 0.754878 % 1);
    return { x: r * Math.cos(angle), z: r * Math.sin(angle), phase: i * 0.618034 % 1 };
  });
  var Medicine = class {
    constructor(scene, parent) {
      this.scene = scene;
      this.parent = parent;
      const g = new BufferGeometry();
      const uv = new Float32BufferAttribute(new Float32Array(quads * 8), 2);
      const indices = [];
      for (let i = 0; i < quads; i++) {
        const j = 4 * i;
        indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
        if (i < quads - 4 * crosses) {
          uv.setXY(j, -1, -1).setXY(j + 1, 1, -1).setXY(j + 2, 1, 1).setXY(j + 3, -1, 1);
        }
      }
      g.setIndex(indices);
      g.setAttribute("position", this.positions);
      g.setAttribute("color", this.colors);
      g.setAttribute("uv", uv);
      const mat = new MeshBasicNodeMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true
      });
      mat.opacityNode = TSL.uv().dot(TSL.uv()).oneMinus().saturate().pow(1.65);
      mat.outputNode = scene.output;
      this.mesh = new Mesh(g, mat);
      this.mesh.name = "Medicine";
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 4;
      parent.add(this.mesh);
    }
    scene;
    parent;
    positions = new Float32BufferAttribute(new Float32Array(quads * 12), 3).setUsage(DynamicDrawUsage);
    colors = new Float32BufferAttribute(new Float32Array(quads * 16), 4).setUsage(DynamicDrawUsage);
    mesh;
    emitter = new Vector3();
    origin = new Vector3();
    right = new Vector3();
    up = new Vector3();
    cursor = 0;
    quad(x, y, z, w, h, red, green, blue, alpha) {
      const { right, up } = this;
      for (let j = 0; j < 4; j++) {
        const a = j === 0 || j === 3 ? -w : w, b = j < 2 ? -h : h;
        this.positions.setXYZ(
          this.cursor,
          x + right.x * a + up.x * b,
          y + right.y * a + up.y * b,
          z + right.z * a + up.z * b
        );
        this.colors.setXYZW(this.cursor++, red, green, blue, alpha);
      }
    }
    fan(t, cabin, side, start, end) {
      const nozzle = this.emitter.set(-0.31, -0.7, side * 2.067).applyMatrix4(cabin.matrix).sub(cabin.position);
      const time = (t - sprayStart) / descent;
      for (let i = start; i < end; i++) {
        const seed = samples[i];
        const u = (time + seed.phase + (side > 0 ? 0.31 : 0)) % 1;
        const born = t - u * descent;
        const alpha = clamp((born - sprayStart) * 9) * clamp((sprayEnd - born) * 8);
        const p = positionAt(born, this.origin);
        const spread = u * (1.55 - 0.55 * u);
        const swirl = Math.sin(6 * born + seed.z * 4) * 0.25;
        const x = p.x + nozzle.x + (2.85 * seed.x + 0.44 * side + swirl) * spread - 0.34 * u;
        const y = (p.y + nozzle.y) * (1 - u) ** 1.32 + 0.27 * u;
        const z = p.z + nozzle.z * (1 - 0.64 * u) + (2 * seed.z + 0.72) * spread;
        if (i < clouds) {
          const radius = 0.29 + spread * (1.29 + 0.31 * seed.z);
          this.quad(x, y, z, radius, radius * 0.81, 0.045 + 0.35 * u, 1, 0.88, alpha * (0.53 - 0.26 * u));
        } else {
          const r = (0.043 + 0.038 * (1 + seed.z)) * (1 + 0.45 * u);
          const light = i % 3 === 0;
          this.quad(x, y, z, r, r * (1.45 - 0.42 * u), light ? 1.45 : 0.014, light ? 1.6 : 0.82, 0.97, alpha);
        }
      }
    }
    draw(t, cabin) {
      this.cursor = 0;
      this.right.set(1, 0, 0);
      this.up.set(0, 0, 1);
      this.quad(cabin.position.x, 0.045, cabin.position.z, 2.4, 1.76, 0.045, 0.03, 0.09, 0.21);
      if (t >= sprayStart && t <= sprayEnd + descent + 1.25) {
        const { quaternion } = this.scene.camera;
        this.right.applyQuaternion(quaternion);
        this.up.set(0, 1, 0).applyQuaternion(quaternion);
        const yaw = -this.parent.rotation.y;
        this.right.applyAxisAngle(vertical, yaw);
        this.up.applyAxisAngle(vertical, yaw);
        for (let i = 0; i < ground; i++) {
          const u = ((t - sprayStart) / 1.08 + samples[i].phase) % 1;
          const born = t - u * 1.08 - descent;
          const p = positionAt(born, this.origin);
          const opacity = clamp((born - sprayStart) * 6) * clamp((sprayEnd - born) * 5) * Math.sin(Math.PI * u);
          const r = 0.9 + 1.6 * u;
          this.quad(
            p.x + samples[i].x * (3.4 + u),
            0.36 + 0.52 * u,
            p.z + 1 + samples[i].z * (2 + u),
            r,
            r * 0.46,
            0.25,
            1.05,
            0.88,
            0.32 * opacity
          );
        }
        this.fan(t, cabin, -1, 0, clouds);
        this.fan(t, cabin, 1, 0, clouds);
        this.fan(t, cabin, -1, clouds, particles);
        this.fan(t, cabin, 1, clouds, particles);
        for (let i = 0; i < crosses; i++) {
          const u = clamp((t - impact - i * 0.143) / 1.29);
          const x = 2.3 - i * 0.36 + Math.sin(i * 2.4) * 2.27;
          const y = 0.72 + 1.87 * u, z = 1.1 + Math.cos(2.4 * i) * 1.86;
          const size = (0.205 + 0.037 * (i % 3)) * Math.sin(Math.PI * u);
          for (let j = 0; j < 4; j++) {
            const edge = j < 2;
            const w = size * (edge ? 1.17 : 1), h = size * (edge ? 0.52 : 0.35);
            this.quad(x, y, z, j % 2 ? h : w, j % 2 ? w : h, edge ? 1.4 : 0.01, edge ? 1.5 : 0.78, edge ? 1.6 : 0.43, 1);
          }
        }
      }
      this.mesh.geometry.setDrawRange(0, this.cursor / 4 * 6);
      this.positions.needsUpdate = this.colors.needsUpdate = true;
    }
  };

  // src/lte/eventClass/pandemic-evacuation/MedicalScene.ts
  var takeoff = 5.8;
  function model(scene, source) {
    function part(name) {
      const mesh = source.getObjectByName(name);
      if (!(mesh instanceof Mesh) || !mesh.geometry.getAttribute("color")) throw Error("Missing medical model " + name);
      const result = scene.clay(mesh.geometry, scene.paint(0.51));
      result.name = name;
      return result;
    }
    const clinic = part("Clinic"), ambulance = part("Ambulance");
    const cabin = part("Cabin"), rotor = part("Rotor"), tail = part("Tail");
    const flight = new Group();
    flight.visible = false;
    scene.root.add(flight);
    flight.add(cabin);
    cabin.add(rotor, tail);
    rotor.position.y = 1.185;
    tail.position.set(2.844, 0.641, 0.164);
    tail.scale.set(0.179, 0.426, 0.224);
    return { clinic, ambulance, flight, cabin, rotor, tail, medicine: new Medicine(scene, flight) };
  }
  var MedicalScene = class {
    constructor(ctx) {
      this.ctx = ctx;
      const bytes = new Uint8Array(ctx.asset("medical"));
      this.ready = new GLTFLoader().parseAsync(bytes.buffer, "").then(({ scene }) => {
        scene.traverse((node) => {
          if (!(node instanceof Mesh)) return;
          if (this.disposed) node.geometry.dispose();
          for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose();
        });
        if (this.disposed) return;
        this.parts = ctx.scene.buildParts(() => model(ctx.scene, scene));
        this.draw();
      });
    }
    ctx;
    ready;
    parts;
    disposed = false;
    sample = new Vector3();
    // Plan the pass in the player's current view. Only the aircraft moves.
    aim() {
      const { gameplay, scene: { camera } } = this.ctx;
      const { state, passengers } = gameplay;
      const axes = camera.matrixWorld.elements;
      const pixels = 195 * camera.projectionMatrix.elements[0];
      const height = 2 * pixels / camera.projectionMatrix.elements[5];
      const scale = Math.min(1.4, 28 / pixels, (height - 238) / (8.2 * pixels));
      const size = pixels * Math.max(0.05, scale);
      const low = height - 103, high = Math.min(low, 146 + 7.15 * size);
      const p = this.sample.set(0, 0, 0).unproject(camera);
      const cx = p.x - p.y * axes[8] / axes[9], cz = p.z - p.y * axes[10] / axes[9];
      let best = Infinity, right = 0, down = Math.max(high, height * 0.62);
      p.set(cx, 0, cz);
      for (let i = 0; i < 8 && gameplay.targetWalker(p, i === 0); i++) {
        p.y = 0.55;
        p.project(camera);
        const x = p.x * 195, y = (1 - p.y) * height / 2;
        const distance = x * x + (y - height * 0.62) ** 2;
        if (distance < best && Math.abs(x) < 195 && y > 132 && y < height - 75 && passengers.hits(p.x / 2, -p.y / 2, height)) {
          best = distance;
          right = x;
          down = y + 0.55 * axes[5] * pixels;
        }
      }
      const dx = Math.max(-46, Math.min(46, right)) / pixels;
      const dz = (Math.max(high, Math.min(low, down)) - height / 2) / (pixels * axes[9]);
      state.x = cx + axes[0] * dx - axes[2] * dz;
      state.z = cz + axes[2] * dx + axes[0] * dz;
      state.heading = Math.atan2(axes[8], axes[10]);
      state.aircraftScale = size / pixels;
      state.travel = 5 + 255 / size;
    }
    draw() {
      if (!this.parts || this.disposed) return;
      const { scene, gameplay } = this.ctx;
      const { gate } = scene;
      const { clinic, ambulance, flight, cabin, rotor, tail, medicine } = this.parts;
      const yaw = -gate.wallAngle;
      clinic.rotation.y = ambulance.rotation.y = yaw;
      clinic.position.set(-gate.radius - 2.17, 0, -1.78).applyQuaternion(clinic.quaternion);
      ambulance.position.set(gate.radius + 2.14, 0, -1.49).applyQuaternion(ambulance.quaternion);
      clinic.position.x += gate.offsetX;
      clinic.position.z += gate.offsetZ;
      ambulance.position.x += gate.offsetX;
      ambulance.position.z += gate.offsetZ;
      const { flight: t, x, z } = gameplay.state;
      flight.visible = t >= 0;
      if (!flight.visible) return;
      flight.position.set(x, 0, z);
      flight.rotation.y = gameplay.state.heading ?? 0;
      flight.scale.setScalar(gameplay.state.aircraftScale ?? 1);
      const inbound = Math.max(0, 1 - t / sprayStart);
      const outbound = Math.max(0, (t - sprayEnd) / (takeoff - sprayEnd));
      positionAt(t, cabin.position);
      cabin.position.x += (inbound ** 2 - outbound ** 2) * (gameplay.state.travel ?? 14);
      cabin.position.y += 2.9 * outbound ** 2;
      cabin.position.z += -3 * inbound ** 2 + 2.1 * outbound ** 2;
      cabin.rotation.set(
        -0.04 + 0.42 * outbound,
        0.98 - 0.53 * (inbound + outbound),
        0.21 * inbound + 0.04 * Math.cos(4 * t) + 0.24 * outbound,
        "YXZ"
      );
      rotor.rotation.y = 22.8 * t;
      tail.rotation.set(Math.PI / 2, -52 * t, 0);
      cabin.updateMatrix();
      medicine.draw(t, cabin);
    }
    dispose() {
      this.disposed = true;
      if (this.parts) this.parts.flight.visible = false;
    }
  };

  // src/lte/eventClass/pandemic-evacuation/index.ts
  function validateConfig(value) {
    const config = value;
    if (!Number.isSafeInteger(config?.intervalSeconds) || config.intervalSeconds < 1 || !Number.isSafeInteger(config.maxIntervalSeconds) || config.maxIntervalSeconds < config.intervalSeconds || !Number.isFinite(config.contactSeconds) || config.contactSeconds <= 0 || !Number.isFinite(config.contactRadius) || config.contactRadius <= 0 || !Number.isSafeInteger(config.maxContacts) || config.maxContacts < 1 || typeof config.sickColor !== "string" || !/^#[0-9a-f]{6}$/i.test(config.sickColor))
      throw Error("Invalid Pandemic Evacuation timing, spread or passenger color");
  }
  var spray = [
    { waveform: "sine", noise: true, fromHz: 2400, toHz: 1550, attackMs: 110, decayMs: 1930, gain: 0.021, delayMs: 0 },
    { waveform: "sine", noise: true, fromHz: 3100, toHz: 1250, attackMs: 320, decayMs: 1260, gain: 0.016, delayMs: 720 }
  ];
  function cureCaption({ layer, gameplay }) {
    let line;
    let fitted = -1;
    if (layer) layer.onRender = () => {
      if (!line?.parent || fitted === gameplay.state.sick) return;
      const bounds = line.getLocalBounds();
      const scale = Math.min(1, 266 / Math.max(1, bounds.width));
      line.scale.set(scale);
      line.x = 170 - (bounds.x + bounds.width / 2) * scale;
      fitted = gameplay.state.sick;
    };
    return () => {
      if (!line?.parent) {
        const panel = layer?.parent?.parent?.getChildByLabel("Package action", true);
        line = panel?.getChildByLabel("Package action count", true) ?? void 0;
        fitted = -1;
      }
      return gameplay.state.sick;
    };
  }
  function createEvent(ctx) {
    const { skin, gameplay, audio } = ctx;
    const config = skin.behaviorConfig;
    validateConfig(config);
    const { intervalSeconds, maxIntervalSeconds, contactSeconds, contactRadius, maxContacts } = config;
    const color = Number.parseInt(config.sickColor.slice(1), 16);
    const { state, passengers } = gameplay;
    const scene = new MedicalScene(ctx);
    const caption = cureCaption(ctx);
    passengers.setEffects({
      contactColor: 16774821,
      contactMix: 0.55,
      contactSeconds: 0.26,
      releaseColor: 7798751,
      releaseSeconds: 1.2
    });
    let restoring = 0;
    let offeredRound = 0;
    let ended = false;
    function nextInterval() {
      return intervalSeconds + Math.floor(Math.random() * (maxIntervalSeconds - intervalSeconds + 1));
    }
    function clear() {
      passengers.release();
      restoring = state.sick = state.contactTime = 0;
      gameplay.offer();
    }
    function arrival() {
      if (state.wait > 0 || state.flight >= 0) return null;
      state.wait = nextInterval();
      if (!state.sick) state.round++;
      state.sick++;
      return color;
    }
    function offer() {
      gameplay.offer({
        instance: state.round,
        gemPrice: "19",
        useActionArt: true,
        icon: [],
        title: "Send the helicopter",
        description: "Cure all sick passengers.",
        videoDismissed: "Finish the video to send the helicopter.",
        hitTestScreen: passengers.hits,
        count: {
          singular: "Cure {count} sick passenger.",
          other: "Cure {count} sick passengers.",
          value: caption,
          color: 1273951,
          bold: true
        }
      });
      offeredRound = state.round;
    }
    function update(seconds) {
      if (ended) return;
      if (restoring) {
        restoring = Math.min(restoring, Math.max(0, passengers.available - passengers.count));
        const batch = Math.min(restoring, maxContacts);
        for (let i = 0; i < batch && passengers.restoreNext(color); i++) restoring--;
      }
      if (state.flight < 0 && gameplay.takeAction()) {
        gameplay.offer();
        state.flight = 0;
        state.wait = nextInterval();
        scene.aim();
      }
      state.wait = Math.max(0, state.wait - seconds);
      if (state.flight >= 0) {
        const before = state.flight;
        state.flight += seconds;
        if (before < sprayStart && state.flight >= sprayStart) audio.play(spray);
        if (before < impact && state.flight >= impact) {
          passengers.highlightRelease();
          clear();
          audio.cheer();
        }
        if (state.flight >= takeoff) state.flight = -1;
      } else {
        if (passengers.count) {
          if (offeredRound !== state.round) offer();
          const elapsed = state.contactTime + seconds;
          const ticks = Math.floor(elapsed / contactSeconds);
          state.contactTime = elapsed % contactSeconds;
          for (let i = 0; i < ticks; i++) passengers.divertNearby(contactRadius, maxContacts);
        } else if (!restoring && state.sick) clear();
      }
      state.sick = passengers.count + restoring;
      scene.draw();
    }
    function leave() {
      if (ended) return;
      ended = true;
      if (ctx.layer) ctx.layer.onRender = null;
      passengers.onArrival(null);
      passengers.release();
      scene.dispose();
    }
    return {
      ready: scene.ready,
      onStart() {
        state.round = 0;
        state.flight = -1;
        clear();
        state.wait = nextInterval();
        passengers.onArrival(arrival);
      },
      onResume() {
        restoring = passengers.restore(state.sick);
        passengers.onArrival(arrival);
        update(0);
      },
      onEnd() {
        gameplay.offer();
        leave();
      },
      update,
      dispose: leave
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior;
}
export function bind(host) { return packageExports(host).createEvent; }