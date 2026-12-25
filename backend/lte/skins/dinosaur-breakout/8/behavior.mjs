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
    patch(0, -0.1125, 0.75, 2.7);
    if (enclosed) for (const side of [-1, 1]) {
      patch(side * 0.7566, -0.1125, 0.2223, 3.6);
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
  var mouthReach = 2.28;
  var mouthRadius = 0.4;
  var stepInterval = 34 / 24;
  var walkSpeed = 1.07 / stepInterval;
  var footRadius = 0.4;
  var lossCooldown = 6;
  var patrol = [[7.2, -1.8], [3.2, 0.7], [6.7, 1.9], [11.6, -0.6]];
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
    constructor(ctx, pose, cageSeconds) {
      this.ctx = ctx;
      this.pose = pose;
      this.cageSeconds = cageSeconds;
      this.state = ctx.gameplay.state;
    }
    ctx;
    pose;
    cageSeconds;
    state;
    prey = { x: 0, z: 0 };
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
      const hunting = !s.cooldown && s.walk % 14 < 8;
      this.nextSearch -= dt;
      if (this.nextSearch <= 0) {
        this.nextSearch = 0.3;
        this.tracking = hunting && this.targetAtMouth();
      }
      const toPreyX = this.prey.x - s.x, toPreyZ = this.prey.z - s.z;
      const chasing = hunting && this.tracking && Math.hypot(toPreyX, toPreyZ) < 9;
      const stop = patrol[s.waypoint];
      let depth = stop[0], side = stop[1];
      if (chasing) {
        const px = this.prey.x - gate.offsetX, pz = this.prey.z - gate.offsetZ;
        depth = Math.max(2.6, Math.min(12, px * axis.x + pz * axis.z - gate.radius));
        side = Math.max(-2, Math.min(2, px * axis.z - pz * axis.x));
      }
      const dx = gate.offsetX + axis.x * (gate.radius + depth) + axis.z * side - s.x;
      const dz = gate.offsetZ + axis.z * (gate.radius + depth) - axis.x * side - s.z;
      const distance = Math.hypot(dx, dz);
      if (!chasing && distance < 0.45) s.waypoint = (s.waypoint + 1) % patrol.length;
      const desired = chasing ? Math.atan2(toPreyX, toPreyZ) : Math.atan2(dx, dz);
      const fromX = s.x, fromZ = s.z, fromYaw = s.yaw;
      const difference = Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
      s.yaw += Math.max(-2.5 * dt, Math.min(2.5 * dt, difference));
      const forwardX = Math.sin(s.yaw), forwardZ = Math.cos(s.yaw);
      if (chasing && !s.biteWait && Math.hypot(
        toPreyX - mouthReach * forwardX,
        toPreyZ - mouthReach * forwardZ
      ) < 1) {
        s.phase = biting;
        s.age = 0;
        this.nextSearch = 0;
        return;
      }
      const gaitSeconds = dt * (chasing ? 1.35 : 1);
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
          left ? 0.62 : 0.63,
          left ? 0.387 : -0.388,
          footRadius,
          fromX + (s.x - fromX) * plant,
          fromZ + (s.z - fromZ) * plant,
          fromYaw + (s.yaw - fromYaw) * plant
        );
      }
    }
    targetAtMouth() {
      const s = this.state, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      this.prey.x = s.x + sin * mouthReach;
      this.prey.z = s.z + cos * mouthReach;
      return this.ctx.gameplay.targetWalker(this.prey, true, false);
    }
    bite(dt) {
      const s = this.state, before = s.age;
      s.age += dt;
      if (before < biteContact) {
        const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
        this.nextSearch -= dt;
        if (this.nextSearch <= 0) {
          this.nextSearch = 0.1;
          this.tracking = this.targetAtMouth();
        }
        if (this.tracking) {
          const dx = this.prey.x - s.x, dz = this.prey.z - s.z;
          if (Math.hypot(dx - sin * mouthReach, dz - cos * mouthReach) < 1.5) {
            const delta = Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos);
            const aimTime = Math.min(dt, biteContact - before);
            s.yaw += Math.max(-1.2 * aimTime, Math.min(1.2 * aimTime, delta));
            const shift = Math.max(-1.6 * aimTime, Math.min(1.6 * aimTime, Math.hypot(dx, dz) - mouthReach));
            s.x += Math.sin(s.yaw) * shift;
            s.z += Math.cos(s.yaw) * shift;
          }
        }
      }
      if (before < biteContact && s.age >= biteContact) this.contact(mouthReach, 0, mouthRadius);
      if (s.age >= biteLength) {
        s.phase = walking;
        s.age = 0;
        s.biteWait = 3;
        this.nextSearch = 0;
      }
    }
    contact(forward, side, radius, hipX = this.state.x, hipZ = this.state.z, yaw = this.state.yaw) {
      const { gameplay } = this.ctx;
      if (gameplay.passengers.available < 2) return;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const x = hipX + sin * forward + cos * side, z = hipZ + cos * forward - sin * side;
      if (gameplay.hitWalkers(x, z, x, z, radius, 1, false)) this.state.cooldown = lossCooldown;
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

  // src/lte/eventClass/dinosaur-breakout/index.ts
  function validateConfig(value) {
    if (!value || typeof value !== "object" || !("cageSeconds" in value) || value.cageSeconds !== 300)
      throw Error("Dinosaur Breakout requires a five-minute cage");
  }
  function createEvent(ctx) {
    const config = ctx.skin.behaviorConfig;
    validateConfig(config);
    const art = createDinosaurArt(ctx);
    const encounter = new DinosaurEncounter(ctx, art.pose, config.cageSeconds);
    let ready = false;
    return {
      ready: art.ready.then(() => {
        ready = true;
      }),
      onStart: () => encounter.resume(),
      onResume: () => encounter.resume(),
      update(dt) {
        if (ready) encounter.update(dt);
      },
      onEnd: () => encounter.end(),
      dispose: () => art.dispose()
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior;
}
export function bind(host) { return packageExports(host).createEvent; }