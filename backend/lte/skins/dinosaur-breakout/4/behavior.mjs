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

  // src/lte/eventClass/dinosaur-breakout/DinosaurArt.ts
  var clipNames = { walk: "TRex_Walk", bite: "TRex_Attack", caged: "TRex_Idle", escape: "TRex_Taunt" };
  var cageWidth = 2.7;
  var cageHeight = 3.35;
  var cageLength = 4.1;
  function ease(start, end, seconds) {
    const t = Math.max(0, Math.min(1, (seconds - start) / (end - start)));
    return t * t * (3 - 2 * t);
  }
  function contactShadow(output) {
    const quad = new BufferGeometry();
    quad.setAttribute("position", new Float32BufferAttribute([-2, 0, -3, -2, 0, 3, 2, 0, 3, 2, 0, -3], 3));
    quad.setAttribute("uv", new Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const material = new MeshBasicNodeMaterial({ color: 5785141, transparent: true, depthWrite: false });
    material.opacityNode = TSL.uv().sub(0.5).length().smoothstep(0.08, 0.5).oneMinus().mul(0.19);
    material.outputNode = output;
    const shadow = new Mesh(quad, material);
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
      const map = mesh.material.map;
      if (map) {
        map.dispose();
        if (typeof ImageBitmap !== "undefined" && map.image instanceof ImageBitmap) map.image.close();
      }
      mesh.material.dispose();
    });
  }
  function createDinosaurArt(ctx) {
    const actor = new Group();
    const shadow = contactShadow(ctx.scene.output);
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
      bounds.min.set(x - 7, 0, z - 7);
      bounds.max.set(x + 7, 8, z + 7);
      const camera = ctx.scene.camera;
      camera.updateWorldMatrix(true, false);
      frustum.setFromProjectionMatrix(
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        camera.coordinateSystem,
        camera.reversedDepth
      );
      actor.visible = frustum.intersectsBox(bounds);
      cage.visible = actor.visible && (mode === "caged" || mode === "escape" && seconds < 1.2);
      if (!actor.visible) return;
      const action = actions.get(mode);
      if (action !== active) {
        active?.stop();
        active = action.reset().play();
        active.paused = true;
      }
      const length = action.getClip().duration;
      const time = mode === "escape" ? 2.05 + seconds : seconds;
      action.time = mode === "bite" || mode === "escape" ? Math.min(length, time) : time % length;
      mixer.update(0);
      if (!cage.visible) return;
      const escaping2 = mode === "escape";
      const tip = escaping2 ? ease(0.22, 0.94, seconds) : 0;
      const angle = -tip * Math.PI * 0.52;
      const shake = escaping2 ? Math.sin(seconds * 49) * 0.055 * (1 - ease(0.12, 0.4, seconds)) : 0;
      const edge = cageWidth * 0.87, shift = edge * (1 - Math.cos(angle));
      const sink = escaping2 ? ease(0.89, 1.2, seconds) * (2 * edge + 0.4) : 0;
      const drop = escaping2 ? 0 : 3 * (1 - ease(0, 0.32, seconds));
      cage.position.set(
        x + Math.cos(yaw) * shift,
        0.085 + drop - edge * Math.sin(angle) - sink,
        z - Math.sin(yaw) * shift
      );
      cage.rotation.set(0, yaw, angle + shake, "YXZ");
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      actor.removeFromParent();
      if (cage) cage.visible = false;
      mixer?.stopAllAction();
      if (mixer) mixer.uncacheRoot(mixer.getRoot());
      actions.clear();
      mixer = void 0;
      for (const file of files) releaseModel(file);
      files.length = 0;
      shadow.geometry.dispose();
      shadow.material.dispose();
    }
    async function load(key) {
      const file = await loader.parseAsync(new Uint8Array(ctx.asset(key)).buffer, "");
      if (disposed) releaseModel(file);
      else files.push(file);
      return file;
    }
    const ready = Promise.all([load("trex"), load("cage")]).then(([dinosaur, enclosure]) => {
      if (disposed) return;
      const body = dinosaur.scene.getObjectByProperty("isSkinnedMesh", true);
      const frame = enclosure.scene.getObjectByProperty("isMesh", true);
      if (!body?.material.map || !frame?.geometry) throw Error("Dinosaur Breakout requires its painted T. rex and cage");
      const skin = new MeshPhysicalNodeMaterial({
        map: body.material.map,
        roughness: body.material.roughness,
        side: body.material.side,
        specularIntensity: 0.4
      });
      skin.outputNode = ctx.scene.output;
      body.material.dispose();
      body.material = skin;
      body.frustumCulled = false;
      dinosaur.scene.scale.setScalar(2);
      actor.add(dinosaur.scene);
      mixer = new AnimationMixer(dinosaur.scene);
      for (const mode2 of Object.keys(clipNames)) {
        const clip = dinosaur.animations.find((clip2) => clip2.name === clipNames[mode2]);
        if (!clip) throw Error("Missing dinosaur animation " + clipNames[mode2]);
        actions.set(mode2, mixer.clipAction(clip));
      }
      enclosure.scene.updateMatrixWorld(true);
      const paint = ctx.scene.paint(frame.material.roughness);
      paint.color.copy(frame.material.color);
      cage = ctx.scene.clay(frame.geometry.clone().applyMatrix4(frame.matrixWorld), paint);
      cage.scale.set(cageWidth, cageHeight, cageLength);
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
  var walkPeriod = 1.375;
  var biteContact = 0.535;
  var biteLength = 28 / 24;
  var escapeSeconds = 1.2;
  var mouthReach = 3;
  var footSide = 1.2;
  var footReach = 0.92;
  var lossCooldown = 6;
  var patrol = [[7.2, -1.8], [3.2, 0.7], [6.7, 1.9], [11.6, -0.6]];
  var cageIcon = [
    { color: 2506297, points: [4, 12, 24, 4, 44, 12, 44, 38, 25, 45, 4, 37] },
    { color: 11913124, points: [7, 13, 24, 7, 40, 13, 24, 19] },
    { color: 6456439, points: [8, 16, 11, 17, 11, 35, 8, 34] },
    { color: 6456439, points: [15, 18, 18, 19, 18, 38, 15, 37] },
    { color: 14082233, points: [23, 20, 26, 20, 26, 41, 23, 41] },
    { color: 10335130, points: [31, 18, 34, 17, 34, 37, 31, 38] },
    { color: 10335130, points: [38, 16, 41, 15, 41, 34, 38, 35] },
    { color: 16170070, points: [21, 26, 28, 26, 28, 33, 21, 33] }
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
        this.prey.x = s.x + Math.sin(s.yaw) * mouthReach;
        this.prey.z = s.z + Math.cos(s.yaw) * mouthReach;
        this.tracking = hunting && this.ctx.gameplay.targetWalker(this.prey, true, false);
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
      const difference = Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
      s.yaw += Math.max(-2.5 * dt, Math.min(2.5 * dt, difference));
      const forwardX = Math.sin(s.yaw), forwardZ = Math.cos(s.yaw);
      if (chasing && !s.biteWait && Math.hypot(toPreyX - mouthReach * forwardX, toPreyZ - mouthReach * forwardZ) < 1) {
        s.phase = biting;
        s.age = 0;
        this.nextSearch = 0;
        return;
      }
      const travel = Math.min(distance, (chasing ? 2.1 : 1.65) * dt);
      if (distance > 1e-3) {
        const stride = travel * Math.max(0, (forwardX * dx + forwardZ * dz) / distance);
        s.x += dx / distance * stride;
        s.z += dz / distance * stride;
      }
      const previousStep = Math.floor(2 * s.walk / walkPeriod);
      s.walk += dt;
      const step = Math.floor(2 * s.walk / walkPeriod);
      if (step !== previousStep && !s.cooldown) {
        const lateral = step % 2 ? -footSide : footSide;
        this.contact(footReach, lateral, 0.55);
      }
    }
    bite(dt) {
      const s = this.state, before = s.age;
      s.age += dt;
      if (before < biteContact) {
        const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
        this.nextSearch -= dt;
        if (this.nextSearch <= 0) {
          this.nextSearch = 0.1;
          this.prey.x = s.x + sin * mouthReach;
          this.prey.z = s.z + cos * mouthReach;
          this.tracking = this.ctx.gameplay.targetWalker(this.prey, true, false);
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
      if (before < biteContact && s.age >= biteContact) this.contact(mouthReach, 0, 0.7);
      if (s.age >= biteLength) {
        s.phase = walking;
        s.age = 0;
        s.biteWait = 3;
        this.nextSearch = 0;
      }
    }
    contact(forward, side, radius) {
      const { gameplay } = this.ctx, s = this.state;
      if (gameplay.passengers.available < 2) return;
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      const x = s.x + sin * forward + cos * side, z = s.z + cos * forward - sin * side;
      if (gameplay.hitWalkers(x, z, x, z, radius, 1, false)) s.cooldown = lossCooldown;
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