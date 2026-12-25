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

  // src/lte/eventClass/dinosaur-breakout/index.ts
  var index_exports = {};
  __export(index_exports, {
    createEvent: () => createEvent,
    validateConfig: () => validateConfig
  });

  // event-host:three/addons/loaders/GLTFLoader.js
  var { GLTFLoader } = host["three/addons/loaders/GLTFLoader.js"];

  // event-host:three/webgpu
  var { AnimationMixer, Bone, Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Frustum, Group, LinearFilter, LoopOnce, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardMaterial, SkinnedMesh, SphereGeometry, TSL, Vector3 } = host["three/webgpu"];

  // src/lte/eventClass/dinosaur-breakout/TransportCage.ts
  function ease(start, end, time) {
    const t = Math.max(0, Math.min(1, (time - start) / (end - start)));
    return t * t * (3 - 2 * t);
  }
  var TransportCage = class {
    root = new Group();
    door;
    skidEdge;
    constructor(scene, model) {
      model.scene.updateMatrixWorld(true);
      const frame = model.scene.getObjectByName("Body");
      const gate = model.scene.getObjectByName("Gate");
      if (!frame?.isMesh || !gate?.isMesh || !frame.geometry.hasAttribute("color") || !gate.geometry.hasAttribute("color"))
        throw Error("Dinosaur Breakout requires a painted transport cage with a hinged gate");
      const paint = scene.paint(0.62);
      const hinge = new Group();
      gate.matrixWorld.decompose(hinge.position, hinge.quaternion, hinge.scale);
      this.skidEdge = Math.abs(hinge.position.x);
      this.door = scene.buildParts(() => {
        const body = scene.clay(frame.geometry.clone().applyMatrix4(frame.matrixWorld), paint);
        const door = scene.clay(gate.geometry.clone(), paint);
        hinge.add(door);
        this.root.add(body, hinge);
        return door;
      });
      this.root.visible = false;
      scene.root.add(this.root);
    }
    pose(x, z, yaw, escaping2, seconds) {
      const drop = escaping2 ? 0 : 2.4 * (1 - ease(0, 0.3, seconds));
      const open = escaping2 ? ease(0.12, 0.43, seconds) : 1 - ease(0.18, 0.52, seconds);
      this.door.rotation.y = -1.82 * open;
      const tip = escaping2 ? ease(0.4, 0.98, seconds) : 0;
      const roll = -1.65 * tip;
      const shake = escaping2 ? Math.sin(seconds * 48) * 0.026 * (1 - ease(0.16, 0.36, seconds)) : 0;
      const shift = this.skidEdge * (1 - Math.cos(roll));
      const settle = escaping2 ? (2 * this.skidEdge + 0.6) * ease(0.95, 1.2, seconds) : 0;
      this.root.position.set(
        x + Math.cos(yaw) * shift,
        0.012 + drop - this.skidEdge * Math.sin(roll) - settle,
        z - Math.sin(yaw) * shift
      );
      this.root.rotation.set(0, yaw, roll + shake, "YXZ");
    }
  };

  // src/lte/eventClass/dinosaur-breakout/DinosaurArt.ts
  var clipNames = { walk: "Walk", bite: "Bite", caged: "Idle", escape: "Escape" };
  function footprint(enclosed) {
    const positions = [], uvs = [], indices = [];
    function patch(x, z, halfWidth, halfLength) {
      const first = positions.length / 3;
      positions.push(
        x - halfWidth,
        0,
        z - halfLength,
        x - halfWidth,
        0,
        z + halfLength,
        x + halfWidth,
        0,
        z + halfLength,
        x + halfWidth,
        0,
        z - halfLength
      );
      uvs.push(0, 0, 0, 1, 1, 1, 1, 0);
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    patch(0, 0.117, 0.75, 2.1);
    if (enclosed) for (const side of [-1, 1]) {
      patch(side * 0.7566, 0.117, 0.2223, 2.79);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
  }
  function contactShadow(output, geometry) {
    const material = new MeshBasicNodeMaterial({ color: 5785141, transparent: true, depthWrite: false });
    material.opacityNode = TSL.uv().sub(0.5).length().smoothstep(0.08, 0.5).oneMinus().mul(0.19);
    material.outputNode = output;
    const shadow = new Mesh(geometry, material);
    shadow.position.y = 0.018;
    shadow.renderOrder = 1;
    return shadow;
  }
  function releaseModel(file) {
    file.scene.removeFromParent();
    file.scene.traverse((node) => {
      const mesh = node;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      mesh.skeleton?.dispose();
      for (const texture of [mesh.material.map, mesh.material.normalMap]) {
        if (!texture) continue;
        texture.dispose();
        if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) texture.image.close();
      }
      mesh.material.dispose();
    });
  }
  function createDinosaurArt(ctx) {
    const actor = new Group();
    const bodyShadow = footprint(false), crateShadow = footprint(true);
    const shadow = contactShadow(ctx.scene.output, bodyShadow);
    actor.add(shadow);
    const frustum = new Frustum(), bounds = new Box3(), viewProjection = new Matrix4();
    const loader = new GLTFLoader(), files = [];
    const actions = /* @__PURE__ */ new Map();
    let cage;
    let mixer, active;
    let disposed = false, mode = "walk", seconds = 0;
    function showPose() {
      if (!mixer || !cage) return;
      const { x, z } = actor.position, yaw = actor.rotation.y;
      bounds.min.set(x - 9, 0, z - 9);
      bounds.max.set(x + 9, 8, z + 9);
      const camera = ctx.scene.camera;
      camera.updateWorldMatrix(true, false);
      frustum.setFromProjectionMatrix(
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        camera.coordinateSystem,
        camera.reversedDepth
      );
      actor.visible = frustum.intersectsBox(bounds);
      cage.root.visible = actor.visible && (mode === "caged" || mode === "escape");
      if (!actor.visible) return;
      const skidsOnGround = mode === "caged" && seconds >= 0.26 || mode === "escape" && seconds < 0.45;
      shadow.geometry = skidsOnGround ? crateShadow : bodyShadow;
      const action = actions.get(mode);
      if (action !== active) {
        active?.stop();
        active = action.reset().play();
        active.paused = true;
      }
      const length = action.getClip().duration;
      action.time = mode === "walk" || mode === "caged" ? seconds % length : Math.min(length, seconds);
      mixer.update(0);
      if (cage.root.visible) cage.pose(x, z, yaw, mode === "escape", seconds);
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      actor.removeFromParent();
      if (cage) cage.root.visible = false;
      mixer?.stopAllAction();
      if (mixer) mixer.uncacheRoot(mixer.getRoot());
      actions.clear();
      mixer = void 0;
      for (const file of files) releaseModel(file);
      files.length = 0;
      bodyShadow.dispose();
      crateShadow.dispose();
      shadow.material.dispose();
    }
    async function load(key) {
      const file = await loader.parseAsync(new Uint8Array(ctx.asset(key)).buffer, "");
      if (disposed) releaseModel(file);
      else files.push(file);
      return file;
    }
    const ready = Promise.all([load("allosaurus"), load("cage")]).then(([dinosaur, enclosure]) => {
      if (disposed) return;
      const body = dinosaur.scene.getObjectByProperty("isSkinnedMesh", true);
      const paint = body?.material;
      if (!paint?.map || !paint.normalMap) throw Error("Dinosaur Breakout requires the painted Allosaurus and its clay normals");
      const paintUvs = body.geometry.getAttribute("uv"), normalUvs = body.geometry.getAttribute("uv1");
      if (!paintUvs || !normalUvs) throw Error("Missing Allosaurus texture coordinates");
      body.geometry.setAttribute("uv", normalUvs);
      body.geometry.setAttribute("uv1", paintUvs);
      paint.map.channel = 1;
      paint.normalMap.channel = 0;
      const skin = new MeshPhysicalNodeMaterial({
        color: paint.color,
        map: paint.map,
        vertexColors: paint.vertexColors,
        normalMap: paint.normalMap,
        normalScale: paint.normalScale,
        roughness: paint.roughness,
        metalness: paint.metalness,
        side: paint.side,
        specularIntensity: paint.specularIntensity,
        specularColor: paint.specularColor
      });
      skin.outputNode = ctx.scene.output;
      paint.dispose();
      body.material = skin;
      body.frustumCulled = false;
      actor.add(dinosaur.scene);
      mixer = new AnimationMixer(dinosaur.scene);
      for (const mode2 of Object.keys(clipNames)) {
        const clip = dinosaur.animations.find((clip2) => clip2.name === clipNames[mode2]);
        if (!clip) throw Error("Missing dinosaur animation " + clipNames[mode2]);
        actions.set(mode2, mixer.clipAction(clip));
      }
      cage = new TransportCage(ctx.scene, enclosure);
      ctx.scene.root.add(actor);
      showPose();
    }).catch((error) => {
      dispose();
      throw error;
    });
    return {
      ready,
      pose(x, z, yaw, next, elapsed) {
        actor.position.set(x, 0, z);
        actor.rotation.y = yaw;
        mode = next;
        seconds = elapsed;
        showPose();
      },
      dispose
    };
  }

  // src/lte/eventClass/dinosaur-breakout/DinosaurEncounter.ts
  var walking = 0;
  var biting = 1;
  var caged = 2;
  var escaping = 3;
  var escapeSeconds = 1.2;
  var biteContact = 0.64;
  var biteLength = 1.24;
  var mouthReach = 1.95;
  var mouthRadius = 0.4;
  var stepInterval = 34 / 24;
  var walkSpeed = 1.07 / stepInterval;
  var footRadius = 0.4;
  var lossCooldown = 6;
  var patrol = [[3.8, 1.4], [1.7, 3.7], [3.8, 0.5], [1.5, -3.6], [5.4, -1.9]];
  var cageIcon = [
    // Raised lifting handle, pallet feet and the cut corners read in silhouette at HUD size.
    { color: 2110006, points: [18, 8, 18, 4, 21, 1, 30, 1, 33, 4, 33, 8, 29, 8, 29, 5, 22, 5, 22, 8] },
    { color: 1715248, points: [2, 12, 12, 6, 43, 6, 46, 9, 46, 35, 36, 42, 35, 42, 35, 45, 29, 45, 29, 42, 11, 42, 11, 45, 5, 45, 5, 41, 2, 38] },
    { color: 6784393, points: [5, 12, 13, 8, 42, 8, 34, 12] },
    { color: 3429467, points: [36, 15, 44, 10, 44, 34, 36, 39] },
    { color: 9677996, points: [38, 16, 41, 14, 41, 31, 38, 33] },
    { color: 3693151, points: [4, 14, 34, 14, 34, 39, 4, 39] },
    { color: 1189675, points: [7, 17, 31, 17, 31, 34, 7, 34] },
    { color: 12177613, points: [10, 16, 13, 16, 13, 35, 10, 35] },
    { color: 12177613, points: [17, 16, 20, 16, 20, 35, 17, 35] },
    { color: 12177613, points: [24, 16, 27, 16, 27, 35, 24, 35] },
    { color: 15841099, points: [28, 22, 35, 22, 35, 28, 28, 28] },
    { color: 4667684, points: [30, 24, 33, 24, 33, 26, 30, 26] },
    { color: 14129206, points: [5, 35, 32, 35, 32, 39, 5, 39] },
    { color: 2700857, points: [11, 35, 15, 35, 12, 39, 8, 39] },
    { color: 2700857, points: [23, 35, 27, 35, 24, 39, 20, 39] }
  ];
  var DinosaurEncounter = class {
    constructor(ctx, pose, cageSeconds, impact) {
      this.ctx = ctx;
      this.pose = pose;
      this.cageSeconds = cageSeconds;
      this.impact = impact;
      this.state = ctx.gameplay.state;
    }
    ctx;
    pose;
    cageSeconds;
    impact;
    state;
    prey = { x: 0, z: 0 };
    victim = { x: 0, z: 0 };
    remaining = 0;
    tracking = false;
    nextSearch = 0;
    resume() {
      const s = this.state;
      if (s.round === void 0) {
        const { gate, approachAxis: axis } = this.ctx.scene;
        const [depth, side] = patrol[0];
        Object.assign(s, {
          phase: walking,
          round: 1,
          age: 0,
          walk: 0,
          waypoint: 1,
          cooldown: 4,
          biteWait: 0,
          x: gate.offsetX + axis.x * (gate.radius + depth) + axis.z * side,
          z: gate.offsetZ + axis.z * (gate.radius + depth) - axis.x * side,
          yaw: Math.atan2(-axis.x, -axis.z)
        });
      }
      if (!this.capture() && (s.phase === walking || s.phase === biting)) this.offer();
      this.draw();
    }
    offer() {
      this.ctx.gameplay.offer({
        title: "Cage the dinosaur",
        description: "Watch a video to keep the dinosaur caged for 5 minutes.",
        videoDismissed: "Finish the video to cage the dinosaur.",
        instance: this.state.round,
        header: "event",
        icon: cageIcon
      });
    }
    capture() {
      const s = this.state;
      if (s.phase !== walking && s.phase !== biting || !this.ctx.gameplay.takeAction()) return false;
      s.phase = caged;
      s.age = 0;
      this.tracking = false;
      this.ctx.gameplay.offer();
      return true;
    }
    update(seconds) {
      const s = this.state;
      if (this.capture()) {
        this.draw();
        return;
      }
      while (seconds > 0) {
        if (s.phase === caged || s.phase === escaping) {
          const duration = s.phase === caged ? this.cageSeconds : escapeSeconds;
          const remaining = duration - s.age;
          if (seconds < remaining) {
            s.age += seconds;
            break;
          }
          seconds -= remaining;
          s.age = 0;
          if (s.phase === caged) s.phase = escaping;
          else {
            s.phase = walking;
            s.round++;
            s.cooldown = s.biteWait = this.nextSearch = 0;
            this.offer();
          }
        } else {
          const dt = Math.min(seconds, 0.1);
          seconds -= dt;
          this.remaining = seconds;
          s.cooldown = Math.max(0, s.cooldown - dt);
          s.biteWait = Math.max(0, s.biteWait - dt);
          if (s.phase === biting) this.bite(dt);
          else this.walk(dt);
        }
      }
      this.draw();
    }
    walk(dt) {
      const s = this.state;
      const { gate, approachAxis: axis } = this.ctx.scene;
      const lastStep = Math.floor(s.walk / stepInterval);
      const nextLeft = (lastStep + 1) % 2 === 0;
      const stepping = s.nextStomp === 1;
      const reach = stepping ? nextLeft ? 0.62 : 0.63 : mouthReach;
      const lateral = stepping ? nextLeft ? 0.387 : -0.388 : 0;
      const hunting = s.cooldown < 1.8;
      this.nextSearch -= dt;
      if (this.nextSearch <= 0) {
        this.nextSearch = 0.1;
        this.tracking = hunting && this.findRider(reach, lateral);
      }
      const toPreyX = this.prey.x - s.x, toPreyZ = this.prey.z - s.z;
      const preyRange = Math.hypot(toPreyX, toPreyZ);
      const chasing = hunting && this.tracking && preyRange < 8 && (stepping || preyRange > mouthReach - 0.75);
      const stop = patrol[s.waypoint];
      let depth = stop[0], side = stop[1];
      const aim = Math.atan2(toPreyX, toPreyZ) - Math.atan2(lateral, reach);
      if (chasing) {
        const px = this.prey.x - gate.offsetX - Math.sin(aim) * reach - Math.cos(aim) * lateral;
        const pz = this.prey.z - gate.offsetZ - Math.cos(aim) * reach + Math.sin(aim) * lateral;
        depth = Math.max(0.65, Math.min(8.5, px * axis.x + pz * axis.z - gate.radius));
        side = Math.max(-5.75, Math.min(5.75, px * axis.z - pz * axis.x));
      }
      const dx = gate.offsetX + axis.x * (gate.radius + depth) + axis.z * side - s.x;
      const dz = gate.offsetZ + axis.z * (gate.radius + depth) - axis.x * side - s.z;
      const distance = Math.hypot(dx, dz);
      if (!chasing && distance < 0.45) s.waypoint = (s.waypoint + 1) % patrol.length;
      const desired = chasing ? aim : Math.atan2(dx, dz);
      const fromX = s.x, fromZ = s.z, fromYaw = s.yaw;
      const difference = Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
      s.yaw += Math.max(-2.5 * dt, Math.min(2.5 * dt, difference));
      const forwardX = Math.sin(s.yaw), forwardZ = Math.cos(s.yaw);
      if (chasing && !stepping && !s.cooldown && !s.biteWait && Math.hypot(
        toPreyX - mouthReach * forwardX,
        toPreyZ - mouthReach * forwardZ
      ) < 0.85) {
        s.phase = biting;
        s.age = 0;
        this.nextSearch = 0;
        return;
      }
      const gaitSeconds = dt * (chasing ? 1.75 : 1);
      const travel = Math.min(distance, walkSpeed * gaitSeconds);
      if (distance > 1e-3) {
        const stride = travel * Math.max(0, (forwardX * dx + forwardZ * dz) / distance);
        s.x += dx / distance * stride;
        s.z += dz / distance * stride;
      }
      const previousWalk = s.walk;
      s.walk += gaitSeconds;
      const step = Math.floor(s.walk / stepInterval);
      if (step !== Math.floor(previousWalk / stepInterval) && !s.cooldown) {
        const left = step % 2 === 0;
        const plant = (step * stepInterval - previousWalk) / gaitSeconds;
        this.contact(
          "stomp",
          left ? 0.62 : 0.63,
          left ? 0.387 : -0.388,
          footRadius,
          fromX + (s.x - fromX) * plant,
          fromZ + (s.z - fromZ) * plant,
          fromYaw + (s.yaw - fromYaw) * plant
        );
      }
    }
    findRider(reach, side) {
      const s = this.state, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      this.prey.x = s.x + sin * reach + cos * side;
      this.prey.z = s.z + cos * reach - sin * side;
      return this.ctx.gameplay.targetWalker(this.prey, true, true);
    }
    bite(dt) {
      const s = this.state, before = s.age;
      s.age += dt;
      if (before < biteContact) {
        const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
        this.nextSearch -= dt;
        if (this.nextSearch <= 0) {
          this.nextSearch = 0.045;
          this.tracking = this.findRider(mouthReach, 0);
        }
        if (this.tracking) {
          const dx = this.prey.x - s.x, dz = this.prey.z - s.z;
          if (Math.hypot(dx - sin * mouthReach, dz - cos * mouthReach) < 2.3) {
            const delta = Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos);
            const aimTime = Math.min(dt, biteContact - before);
            s.yaw += Math.max(-2.2 * aimTime, Math.min(2.2 * aimTime, delta));
            const shift = Math.max(-2.35 * aimTime, Math.min(2.35 * aimTime, Math.hypot(dx, dz) - mouthReach));
            s.x += Math.sin(s.yaw) * shift;
            s.z += Math.cos(s.yaw) * shift;
          }
        }
      }
      if (before < biteContact && s.age >= biteContact) this.contact("bite", mouthReach, 0, mouthRadius);
      if (s.age >= biteLength) {
        s.phase = walking;
        s.age = 0;
        s.biteWait = 0.85;
        this.nextSearch = 0;
      }
    }
    contact(kind, forward, side, radius, hipX = this.state.x, hipZ = this.state.z, yaw = this.state.yaw) {
      const { gameplay } = this.ctx;
      if (this.state.cooldown || gameplay.passengers.available < 2) return;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const x = hipX + sin * forward + cos * side, z = hipZ + cos * forward - sin * side;
      this.victim.x = x;
      this.victim.z = z;
      if (!gameplay.targetWalker(this.victim, true, true) || Math.hypot(this.victim.x - x, this.victim.z - z) > radius) return;
      const { x: riderX, z: riderZ } = this.victim;
      if (gameplay.hitWalkers(riderX, riderZ, riderX, riderZ, 1e-4, 1, true)) {
        this.state.cooldown = lossCooldown;
        this.state.nextStomp = kind === "bite" ? 1 : 0;
        this.impact(kind, riderX, riderZ, this.remaining);
      }
    }
    draw() {
      const s = this.state;
      const mode = s.phase === walking ? "walk" : s.phase === biting ? "bite" : s.phase === caged ? "caged" : "escape";
      this.pose(s.x, s.z, s.yaw, mode, s.phase === walking ? s.walk : s.age);
    }
    end() {
      this.ctx.gameplay.offer();
    }
  };

  // src/lte/eventClass/dinosaur-breakout/DinosaurImpact.ts
  var impactSounds = {
    stomp: [
      { waveform: "sine", fromHz: 112, toHz: 42, attackMs: 4, decayMs: 270, gain: 0.054, delayMs: 0 },
      { waveform: "triangle", fromHz: 260, toHz: 101, decayMs: 105, gain: 0.029, delayMs: 1 },
      { waveform: "sine", noise: true, fromHz: 1400, toHz: 310, decayMs: 180, gain: 0.02, delayMs: 12 }
    ],
    bite: [
      { waveform: "sine", noise: true, fromHz: 2600, toHz: 980, attackMs: 2, decayMs: 70, gain: 0.032, delayMs: 0 },
      { waveform: "triangle", fromHz: 485, toHz: 130, attackMs: 2, decayMs: 96, gain: 0.036, delayMs: 8 },
      { waveform: "sine", fromHz: 130, toHz: 60, decayMs: 140, gain: 0.031, delayMs: 30 }
    ]
  };
  var ochre = new Color(11628598);
  var chalk = new Color(16768914);
  var dust = new Color(14261088);
  var plum = new Color(7941446);
  var orange = new Color(16615497);
  var ivory = new Color(16773055);
  var circle = Array.from({ length: 33 }, (_, i) => [Math.cos(i * Math.PI / 16), Math.sin(i * Math.PI / 16)]);
  var lifetime = 1.12;
  var DinosaurImpact = class {
    constructor(ctx) {
      this.ctx = ctx;
      this.geometry.setAttribute("position", this.positions);
      this.geometry.setAttribute("color", this.colors);
      this.geometry.setDrawRange(0, 0);
      this.material.outputNode = ctx.scene.output;
      this.mesh.visible = false;
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 5;
      ctx.scene.root.add(this.mesh);
    }
    ctx;
    geometry = new BufferGeometry();
    positions = new BufferAttribute(new Float32Array(768 * 3), 3).setUsage(DynamicDrawUsage);
    colors = new BufferAttribute(new Float32Array(768 * 3), 3).setUsage(DynamicDrawUsage);
    material = new MeshBasicNodeMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true
    });
    mesh = new Mesh(this.geometry, this.material);
    right = new Vector3();
    up = new Vector3();
    screen = new Vector3();
    count = 0;
    age = 0;
    kind = "stomp";
    show(kind, x, z, age) {
      if (age >= lifetime) return;
      this.kind = kind;
      this.age = age;
      this.mesh.position.set(x, kind === "bite" ? 0.91 : 0.045, z);
      this.mesh.visible = true;
      this.material.depthTest = kind === "stomp";
      this.update(0);
      if (age < 0.2) {
        this.screen.copy(this.mesh.position).project(this.ctx.scene.camera);
        this.ctx.audio.play(impactSounds[kind], Math.max(-0.75, Math.min(0.75, this.screen.x * 0.65)), kind);
      }
    }
    update(dt) {
      if (!this.mesh.visible) return;
      this.age += dt;
      if (this.age >= lifetime) {
        this.mesh.visible = false;
        return;
      }
      const camera = this.ctx.scene.camera;
      camera.updateWorldMatrix(true, false);
      this.right.setFromMatrixColumn(camera.matrixWorld, 0);
      this.up.setFromMatrixColumn(camera.matrixWorld, 1);
      const t = this.age / lifetime;
      this.material.opacity = Math.min(1, (1 - t) * 3);
      this.count = 0;
      if (this.kind === "stomp") this.stomp(t);
      else this.bite(t);
      this.geometry.setDrawRange(0, this.count);
      for (const attribute of [this.positions, this.colors]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, this.count * 3);
        attribute.needsUpdate = true;
      }
    }
    vertex(x, y, z, color) {
      this.positions.setXYZ(this.count, x, y, z);
      this.colors.setXYZ(this.count++, color.r, color.g, color.b);
    }
    face(x, y, z, dx, dy, color) {
      this.vertex(
        x + this.right.x * dx + this.up.x * dy,
        y + this.right.y * dx + this.up.y * dy,
        z + this.right.z * dx + this.up.z * dy,
        color
      );
    }
    ring(radius, width, y, color) {
      for (let i = 0; i < 32; i++) {
        const [ax, az] = circle[i], [bx, bz] = circle[i + 1], inner = radius - width;
        this.vertex(ax * inner, y, az * inner, color);
        this.vertex(ax * radius, y, az * radius, color);
        this.vertex(bx * radius, y, bz * radius, color);
        this.vertex(bx * radius, y, bz * radius, color);
        this.vertex(bx * inner, y, bz * inner, color);
        this.vertex(ax * inner, y, az * inner, color);
      }
    }
    stomp(t) {
      const spread = 1 - (1 - t) ** 2;
      const radius = 0.3 + 1.52 * spread;
      this.ring(radius, 0.15 - 0.08 * t, 0.025, ochre);
      this.ring(radius - 0.03, 0.045, 0.032, chalk);
      for (let i = 0; i < 9; i++) {
        const angle = i * 2.4, distance = 0.19 + spread * (1 + i % 3 * 0.22);
        const x = Math.cos(angle) * distance, z = Math.sin(angle) * distance;
        const size = (0.22 + 0.14 * Math.sin(Math.PI * t)) * (1 - t * 0.4);
        const y = size * 0.6 + 0.5 * spread + 0.12 * Math.sin(i);
        for (let edge = 0; edge < 8; edge++) {
          const [ax, ay] = circle[edge * 4], [bx, by] = circle[(edge + 1) * 4];
          this.face(x, y, z, 0, 0, dust);
          this.face(x, y, z, ax * size, ay * size * 0.8, ay > 0.1 ? chalk : ochre);
          this.face(x, y, z, bx * size, by * size * 0.8, by > 0.1 ? chalk : ochre);
        }
      }
    }
    bite(t) {
      const lift = 0.42 * t, snap = Math.min(1, t / 0.2);
      const gap = 0.37 * (1 - snap) + 0.07 + 0.16 * t;
      for (const side of [-1, 1]) {
        for (let i = -1; i <= 1; i++) {
          const x = i * 0.32, y = side * (gap + 0.14 + Math.abs(i) * 0.09);
          this.face(0, lift, 0, x - 0.22, y + side * 0.25, plum);
          this.face(0, lift, 0, x + 0.22, y + side * 0.25, plum);
          this.face(0, lift, 0, x + 0.035 * side, y - side * 0.26, plum);
          this.face(0, lift, 0, x - 0.16, y + side * 0.2, ivory);
          this.face(0, lift, 0, x + 0.16, y + side * 0.2, ivory);
          this.face(0, lift, 0, x + 0.025 * side, y - side * 0.14, orange);
        }
      }
      for (let i = 0; i < 8; i++) {
        const [dx, dy] = circle[i * 4 + 1], inner = 0.52 + 0.47 * t, length = 0.33 * (1 - t) + 0.11;
        this.face(0, lift, 0, dx * inner - dy * 0.105, dy * inner + dx * 0.105, orange);
        this.face(0, lift, 0, dx * (inner + length), dy * (inner + length), ivory);
        this.face(0, lift, 0, dx * inner + dy * 0.105, dy * inner - dx * 0.105, orange);
      }
    }
    dispose() {
      this.mesh.removeFromParent();
      this.geometry.dispose();
      this.material.dispose();
    }
  };

  // src/lte/eventClass/dinosaur-breakout/RangerTrip.ts
  var smooth = (u) => u * u * (3 - 2 * u);
  var RangerTrip = class {
    lastUnpaid;
    clockKey;
    queuedKey;
    constructor(slot) {
      this.clockKey = "rangerTripSeconds" + slot;
      this.queuedKey = "rangerTripQueued" + slot;
    }
    distance(station, dt, saved) {
      const { state, unpaidWalkers, cycleSeconds } = station;
      const newLoad = this.lastUnpaid !== void 0 && unpaidWalkers > this.lastUnpaid;
      this.lastUnpaid = unpaidWalkers;
      const key = this.clockKey;
      const automatic = state === "automated";
      const duration = Math.max(automatic ? 2.5 : 1, cycleSeconds);
      const finishingFastTrip = cycleSeconds < 1 && (saved[key] !== void 0 || newLoad);
      if (state === "locked" || state === "ready" && !finishingFastTrip) {
        delete saved[key];
        delete saved[this.queuedKey];
        return 0;
      }
      let age = saved[key];
      if (age === void 0) {
        if (automatic && !newLoad) return 0;
        age = 0;
      } else if (newLoad && (automatic || finishingFastTrip)) {
        saved[this.queuedKey] = 1;
      }
      age = Math.min(duration, age + dt);
      if (age >= duration && saved[this.queuedKey]) {
        delete saved[this.queuedKey];
        saved[key] = 0;
      } else if (age >= duration && (automatic || state === "ready")) delete saved[key];
      else saved[key] = age;
      const dwell = Math.min(duration * 0.065, automatic ? 0.55 : 0.18);
      const drive = Math.min(duration * 0.42, 1.15);
      const u = Math.max(0, Math.min(1, (age - dwell) / drive, (duration - age) / drive));
      return smooth(u);
    }
  };

  // src/lte/eventClass/dinosaur-breakout/RangerStations.ts
  var fleet = [
    { mesh: "RangerJeep", doorZ: -0.15 },
    { mesh: "FieldPickup", doorZ: 0.1 },
    { mesh: "Medical4x4", doorZ: -0.72 },
    { mesh: "SafariTransport", doorZ: -0.64 }
  ];
  function boardingSteps() {
    const positions = [], colors = [];
    for (const [x, y, width, height, depth, hex] of [
      [0.56, 0.085, 0.34, 0.17, 0.9, 8357757],
      [0.464, 0.173, 0.095, 8e-3, 0.82, 15842639],
      [0.86, 0.128, 0.26, 0.256, 0.9, 7568755],
      [1.16, 0.174, 0.34, 0.348, 0.9, 6450532]
    ]) {
      const box = new BoxGeometry(width, height, depth);
      const vertices = box.getAttribute("position"), index = box.index, color = new Color(hex);
      for (let i = 0; i < index.count; i++) {
        const v = index.getX(i);
        positions.push(vertices.getX(v) + x, vertices.getY(v) + y, vertices.getZ(v));
        colors.push(color.r, color.g, color.b);
      }
      box.dispose();
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
  var RangerStations = class {
    constructor(ctx) {
      this.ctx = ctx;
      this.ready = this.load();
    }
    ctx;
    ready;
    bays = [];
    center = new Vector3();
    disposed = false;
    async load() {
      const { scene } = this.ctx;
      const bytes = this.ctx.asset("ranger-vehicles");
      const file = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, "");
      try {
        if (this.disposed) return;
        file.scene.updateMatrixWorld(true);
        const models = fleet.map(({ mesh: name }) => {
          const mesh = file.scene.getObjectByName(name);
          if (!mesh?.isMesh || !mesh.geometry.hasAttribute("color") || !mesh.geometry.hasAttribute("normal"))
            throw Error("Dinosaur Breakout requires a painted vehicle: " + name);
          return mesh;
        });
        const ground = scene.paint(0.93);
        scene.buildParts(() => {
          for (const mesh of models) {
            const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
            geometry.computeBoundingBox();
            const bounds = geometry.boundingBox;
            const vehicle = scene.clay(geometry, scene.paint(0.7));
            vehicle.name = mesh.name;
            const landing = scene.clay(boardingSteps(), ground);
            landing.name = mesh.name + " boarding steps";
            this.bays.push({
              vehicle,
              landing,
              halfWidth: Math.max(-bounds.min.x, bounds.max.x),
              trip: new RangerTrip(this.bays.length)
            });
          }
        });
        this.update(0);
      } finally {
        file.scene.traverse((object) => {
          const mesh = object;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
        });
      }
    }
    update(dt) {
      if (this.disposed || !this.bays.length) return;
      const { scene, read } = this.ctx;
      const { gate, approachAxis } = scene;
      for (const station of read.stations) {
        const bay = this.bays[station.slot];
        if (!bay) continue;
        const { vehicle, landing } = bay;
        landing.visible = scene.stationCenter(station.slot, this.center);
        const distance = bay.trip.distance(station, dt, this.ctx.gameplay.state);
        vehicle.visible = landing.visible && distance < 1;
        if (!landing.visible) continue;
        const x = this.center.x, z = this.center.z;
        const side = (x - gate.offsetX) * approachAxis.z - (z - gate.offsetZ) * approachAxis.x >= 0 ? 1 : -1;
        const yaw = side * Math.PI / 6;
        const sin = Math.sin(yaw), cos = Math.cos(yaw);
        const outwardX = side * cos, outwardZ = -side * sin;
        const doorGap = cos + 0.16;
        const offset = doorGap + bay.halfWidth;
        const doorZ = fleet[station.slot].doorZ;
        landing.rotation.y = side > 0 ? yaw : yaw + Math.PI;
        landing.position.set(x, 0, z);
        const travel = 17 * distance;
        const afterSteps = Math.max(0, travel - 4.35), bend = Math.min(7, afterSteps);
        const turn = bend / 7, arc = bend * turn / 2;
        const forward = Math.min(4.35, travel) + bend - arc;
        const outward = arc + Math.max(0, afterSteps - 7);
        const laneX = side * approachAxis.z, laneZ = -side * approachAxis.x;
        vehicle.position.set(
          x + outwardX * offset + sin * (forward - doorZ) + laneX * outward,
          0,
          z + outwardZ * offset + cos * (forward - doorZ) + laneZ * outward
        );
        vehicle.rotation.y = Math.atan2(sin * (1 - turn) + laneX * turn, cos * (1 - turn) + laneZ * turn);
        vehicle.scale.setScalar(smooth(Math.min(1, (1 - distance) * 18)));
        const brightness = station.state === "locked" ? 0.44 : 1;
        vehicle.paint.color.setRGB(brightness, brightness, brightness);
      }
    }
    dispose() {
      this.disposed = true;
      for (const { vehicle, landing } of this.bays) vehicle.visible = landing.visible = false;
    }
  };

  // src/lte/eventClass/dinosaur-breakout/index.ts
  function validateConfig(value) {
    if (!value || typeof value !== "object" || !("cageSeconds" in value) || value.cageSeconds !== 300)
      throw Error("Dinosaur Breakout requires a five-minute cage");
  }
  function createEvent(ctx) {
    const config = ctx.skin.behaviorConfig;
    validateConfig(config);
    const art = createDinosaurArt(ctx);
    const impacts = new DinosaurImpact(ctx);
    const stations = new RangerStations(ctx);
    const encounter = new DinosaurEncounter(ctx, art.pose, config.cageSeconds, (kind, x, z, age) => impacts.show(kind, x, z, age));
    let ready = false;
    return {
      audioPreviews: impactSounds,
      ready: Promise.all([art.ready, stations.ready]).then(() => {
        ready = true;
      }),
      onStart: () => encounter.resume(),
      onResume: () => encounter.resume(),
      update(dt) {
        if (!ready) return;
        stations.update(dt);
        impacts.update(dt);
        encounter.update(dt);
      },
      onEnd: () => encounter.end(),
      dispose() {
        stations.dispose();
        impacts.dispose();
        art.dispose();
      }
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior;
}
export function bind(host) { return packageExports(host).createEvent; }