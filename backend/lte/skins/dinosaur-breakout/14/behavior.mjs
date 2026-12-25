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

  // src/lte/eventClass/dinosaur-breakout/DinosaurAttackTiming.ts
  var biteCatchMs = 640;
  var biteReleaseMs = 1180;
  var biteEndMs = 1550;
  var kickContactMs = 400;
  var kickEndMs = 940;
  var kickRemainingMs = kickEndMs - kickContactMs;
  var biteTiming = {
    contact: biteCatchMs / 1e3,
    release: biteReleaseMs / 1e3,
    length: biteEndMs / 1e3,
    hold: (biteReleaseMs - biteCatchMs) / 1e3,
    recovery: (biteEndMs - biteReleaseMs) / 1e3
  };
  var kickTiming = {
    contact: kickContactMs / 1e3,
    length: kickEndMs / 1e3,
    // A connected kick plays out, then the mouth catches the same rider in the bite clip.
    toCatch: (kickRemainingMs + biteCatchMs) / 1e3,
    toRelease: (kickRemainingMs + biteReleaseMs) / 1e3
  };
  var throwFlight = { lens: 0.82, ground: 1.32 };

  // src/lte/eventClass/dinosaur-breakout/AllosaurusThrowPose.ts
  function ease(start, end, time) {
    const u = Math.max(0, Math.min(1, (time - start) / (end - start)));
    return u * u * (3 - 2 * u);
  }
  var AllosaurusThrowPose = class {
    neck;
    head;
    neckRotation;
    headRotation;
    neckPosition;
    from = new Vector3();
    work = new Vector3();
    correction;
    partial;
    world;
    parentInverse;
    applied = false;
    constructor(rig) {
      const bone = (name) => {
        const node = rig.getObjectByName(name);
        if (!node) throw Error("Missing Allosaurus throw joint " + name);
        return node;
      };
      this.neck = bone("Neck");
      this.head = bone("Head");
      this.neckRotation = this.neck.quaternion.clone();
      this.headRotation = this.head.quaternion.clone();
      this.neckPosition = this.neck.position.clone();
      this.correction = rig.quaternion.clone();
      this.partial = rig.quaternion.clone();
      this.world = rig.quaternion.clone();
      this.parentInverse = rig.quaternion.clone();
    }
    restore() {
      if (!this.applied) return;
      this.neck.quaternion.copy(this.neckRotation);
      this.head.quaternion.copy(this.headRotation);
      this.neck.position.copy(this.neckPosition);
      this.applied = false;
    }
    alignSkull(joint, axis, amount) {
      if (!amount) return;
      this.from.set(0.026953, -0.36279, 0.931481).applyQuaternion(this.head.getWorldQuaternion(this.world)).normalize();
      this.correction.setFromUnitVectors(this.from, axis);
      this.partial.identity().slerp(this.correction, amount);
      joint.getWorldQuaternion(this.world);
      joint.parent.getWorldQuaternion(this.parentInverse).invert();
      joint.quaternion.copy(this.parentInverse.multiply(this.partial).multiply(this.world));
    }
    apply(axis, seconds) {
      if (seconds <= biteTiming.contact || seconds >= biteTiming.length) return;
      this.neckRotation.copy(this.neck.quaternion);
      this.headRotation.copy(this.head.quaternion);
      this.neckPosition.copy(this.neck.position);
      this.applied = true;
      const aiming = ease(0.87, 1.105, seconds) * (1 - ease(1.23, biteTiming.length, seconds));
      this.alignSkull(this.neck, axis, 0.48 * aiming);
      this.alignSkull(this.head, axis, aiming);
      const reach = -0.17 * ease(0.93, 1.085, seconds) + 0.53 * ease(1.105, 1.205, seconds) - 0.36 * ease(1.225, 1.53, seconds);
      this.neck.parent.getWorldQuaternion(this.parentInverse).invert();
      this.neck.position.addScaledVector(this.work.copy(axis).applyQuaternion(this.parentInverse), reach);
    }
  };

  // src/lte/eventClass/dinosaur-breakout/TransportCage.ts
  function ease2(start, end, time) {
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
      const drop = escaping2 ? 0 : 2.4 * (1 - ease2(0, 0.3, seconds));
      const open = escaping2 ? ease2(0.12, 0.43, seconds) : 1 - ease2(0.18, 0.52, seconds);
      this.door.rotation.y = -1.82 * open;
      const tip = escaping2 ? ease2(0.4, 0.98, seconds) : 0;
      const roll = -1.65 * tip;
      const shake = escaping2 ? Math.sin(seconds * 48) * 0.026 * (1 - ease2(0.16, 0.36, seconds)) : 0;
      const shift = this.skidEdge * (1 - Math.cos(roll));
      const settle = escaping2 ? (2 * this.skidEdge + 0.6) * ease2(0.95, 1.2, seconds) : 0;
      this.root.position.set(
        x + Math.cos(yaw) * shift,
        0.012 + drop - this.skidEdge * Math.sin(roll) - settle,
        z - Math.sin(yaw) * shift
      );
      this.root.rotation.set(0, yaw, roll + shake, "YXZ");
    }
  };

  // src/lte/eventClass/dinosaur-breakout/DinosaurArt.ts
  var clipNames = { walk: "Walk", bite: "Bite", kick: "Kick", caged: "Idle", escape: "Escape" };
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
    const catchGrip = new Vector3(), releaseGrip = new Vector3(), aimedRelease = new Vector3();
    const throwAxis = new Vector3(), direction = new Vector3(), sampleAxis = new Vector3(), up = new Vector3(0, 1, 0);
    let steering;
    let hasAim = false, cachedYaw;
    let grip;
    let cage;
    let mixer, active;
    let disposed = false, mode = "walk", seconds = 0;
    function sampleMotion(next, elapsed, sampleYaw = actor.rotation.y) {
      steering?.restore();
      const action = actions.get(next);
      if (action !== active) {
        active?.stop();
        active = action.reset().play();
        active.paused = true;
      }
      const length = action.getClip().duration;
      action.time = next === "walk" || next === "caged" ? elapsed % length : Math.max(0, Math.min(length, elapsed));
      mixer.update(0);
      if (next === "bite" && hasAim && steering) {
        const axis = sampleYaw === actor.rotation.y ? throwAxis : sampleAxis.copy(throwAxis).applyAxisAngle(up, actor.rotation.y - sampleYaw);
        steering.apply(axis, elapsed);
      }
    }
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
      if (!actor.visible && mode !== "bite") return;
      const skidsOnGround = mode === "caged" && seconds >= 0.26 || mode === "escape" && seconds < 0.45;
      shadow.geometry = skidsOnGround ? crateShadow : bodyShadow;
      sampleMotion(mode, seconds);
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
      grip = void 0;
      steering = void 0;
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
      grip = dinosaur.scene.getObjectByName("MouthGrip");
      if (!grip) throw Error("Missing Allosaurus jaw grip socket");
      sampleMotion("bite", biteTiming.contact);
      actor.worldToLocal(grip.getWorldPosition(catchGrip));
      sampleMotion("bite", biteTiming.release);
      actor.worldToLocal(grip.getWorldPosition(releaseGrip));
      steering = new AllosaurusThrowPose(dinosaur.scene);
      cage = new TransportCage(ctx.scene, enclosure);
      ctx.scene.root.add(actor);
      showPose();
    }).catch((error) => {
      dispose();
      throw error;
    });
    function placeGrip(out, local, origin) {
      if (!origin) return actor.localToWorld(out.copy(local));
      const { x, y, z } = local, sin = Math.sin(origin.yaw), cos = Math.cos(origin.yaw);
      return ctx.scene.root.localToWorld(out.set(origin.x + cos * x + sin * z, y, origin.z - sin * x + cos * z));
    }
    function mouthPosition(out, biteSeconds, origin) {
      if (!grip || disposed) return false;
      const atYaw = origin?.yaw ?? actor.rotation.y;
      if (biteSeconds === biteTiming.contact) {
        placeGrip(out, catchGrip, origin);
      } else if (biteSeconds === biteTiming.release && (!hasAim || cachedYaw === atYaw)) {
        placeGrip(out, hasAim ? aimedRelease : releaseGrip, origin);
      } else if (biteSeconds !== void 0 || origin) {
        sampleMotion(biteSeconds === void 0 ? mode : "bite", biteSeconds ?? seconds, atYaw);
        actor.worldToLocal(grip.getWorldPosition(out));
        if (biteSeconds === biteTiming.release && hasAim) {
          aimedRelease.copy(out);
          cachedYaw = atYaw;
        }
        sampleMotion(mode, seconds);
        placeGrip(out, out, origin);
      } else {
        if (!actor.visible && mode !== "bite") sampleMotion(mode, seconds);
        grip.getWorldPosition(out);
      }
      return true;
    }
    return {
      ready,
      mouthPosition,
      aimThrow(worldAxis) {
        const aiming = !!worldAxis && worldAxis.lengthSq() > 1e-12;
        if (aiming) direction.copy(worldAxis).normalize();
        if (aiming === hasAim && (!aiming || direction.distanceToSquared(throwAxis) < 1e-14)) return;
        hasAim = aiming;
        if (aiming) throwAxis.copy(direction);
        cachedYaw = void 0;
        if (mode === "bite") showPose();
      },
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
  var kicking = 4;
  var escapeSeconds = 1.2;
  var attacks = {
    bite: { contact: biteTiming.contact, length: biteTiming.length, forward: 1.95, side: 0, radius: 0.4 },
    kick: { contact: kickTiming.contact, length: kickTiming.length, forward: 1.38, side: 0.387, radius: 0.41 }
  };
  var stepInterval = 34 / 24;
  var walkSpeed = 1.07 / stepInterval;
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
    constructor(ctx, pose, cageSeconds, impact, finishThrow) {
      this.ctx = ctx;
      this.pose = pose;
      this.cageSeconds = cageSeconds;
      this.impact = impact;
      this.finishThrow = finishThrow;
      this.state = ctx.gameplay.state;
    }
    ctx;
    pose;
    cageSeconds;
    impact;
    finishThrow;
    state;
    prey = { x: 0, z: 0 };
    victim = { x: 0, z: 0 };
    remaining = 0;
    tracking = false;
    nextSearch = 0;
    resume(restoreVisual) {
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
      if (!this.capture() && s.phase !== caged && s.phase !== escaping) {
        this.offer();
        if (restoreVisual && s.cooldown > 0 && s.throwX !== void 0)
          this.showLastHit(restoreVisual, lossCooldown - s.cooldown);
      }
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
      if (s.phase === caged || s.phase === escaping || !this.ctx.gameplay.takeAction()) return false;
      s.phase = caged;
      s.chainedCatch = 0;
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
          const duration2 = s.phase === caged ? this.cageSeconds : escapeSeconds;
          const remaining = duration2 - s.age;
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
          const kind = s.phase === biting ? "bite" : s.phase === kicking ? "kick" : void 0;
          const dt = Math.min(seconds, 0.1, kind ? this.attackLength(kind) - s.age : Infinity);
          seconds -= dt;
          this.remaining = seconds;
          s.cooldown = Math.max(0, s.cooldown - dt);
          s.biteWait = Math.max(0, s.biteWait - dt);
          if (kind) this.attack(kind, dt);
          else this.walk(dt);
        }
      }
      this.draw();
    }
    walk(dt) {
      const s = this.state;
      const { gate, approachAxis: axis } = this.ctx.scene;
      const kind = s.nextKick ? "kick" : "bite";
      const { forward: reach, side: lateral } = attacks[kind];
      const hunting = s.cooldown < 1.8;
      this.nextSearch -= dt;
      if (this.nextSearch <= 0) {
        this.nextSearch = 0.1;
        this.tracking = hunting && this.findRider(reach, lateral);
      }
      const toPreyX = this.prey.x - s.x, toPreyZ = this.prey.z - s.z;
      const preyRange = Math.hypot(toPreyX, toPreyZ);
      const chasing = hunting && this.tracking && preyRange < 8 && preyRange > 0.35;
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
      const difference = Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
      s.yaw += Math.max(-2.5 * dt, Math.min(2.5 * dt, difference));
      const forwardX = Math.sin(s.yaw), forwardZ = Math.cos(s.yaw);
      if (chasing && !s.cooldown && !s.biteWait && Math.hypot(
        toPreyX - reach * forwardX - lateral * forwardZ,
        toPreyZ - reach * forwardZ + lateral * forwardX
      ) < 0.85) {
        s.phase = kind === "bite" ? biting : kicking;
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
      s.walk += gaitSeconds;
    }
    findRider(reach, side) {
      const s = this.state, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      this.prey.x = s.x + sin * reach + cos * side;
      this.prey.z = s.z + cos * reach - sin * side;
      return this.ctx.gameplay.targetWalker(this.prey, true, true);
    }
    attackLength(kind) {
      const s = this.state;
      if (kind === "bite" && s.cooldown > 0 && (s.nextKick || s.chainedCatch))
        return biteTiming.release + (this.towardCamera() ? throwFlight.lens : throwFlight.ground);
      return attacks[kind].length;
    }
    attack(kind, dt) {
      const s = this.state, before = s.age;
      const { contact, forward, side, radius } = attacks[kind];
      s.age += dt;
      const catching = kind === "bite" && s.chainedCatch === 1;
      if (!catching && before < contact) {
        const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
        this.nextSearch -= dt;
        if (this.nextSearch <= 0) {
          this.nextSearch = 0.045;
          this.tracking = this.findRider(forward, side);
        }
        if (this.tracking) {
          const dx = this.prey.x - s.x, dz = this.prey.z - s.z;
          if (Math.hypot(dx - sin * forward - cos * side, dz - cos * forward + sin * side) < 2.3) {
            const aimTime = Math.min(dt, contact - before);
            const desired = Math.atan2(dx, dz) - Math.atan2(side, forward);
            const delta = Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
            s.yaw += Math.max(-2.2 * aimTime, Math.min(2.2 * aimTime, delta));
            const rangeError = Math.hypot(dx, dz) - Math.hypot(forward, side);
            const shift = Math.max(-2.35 * aimTime, Math.min(2.35 * aimTime, rangeError));
            s.x += Math.sin(s.yaw) * shift;
            s.z += Math.cos(s.yaw) * shift;
          }
        }
        if (s.age >= contact) this.contact(kind, forward, side, radius, this.remaining + s.age - contact);
      }
      if (s.age >= this.attackLength(kind)) {
        if (kind === "bite") this.finishThrow?.();
        s.phase = kind === "kick" && s.chainedCatch ? biting : walking;
        if (s.phase === walking) s.chainedCatch = 0;
        s.age = 0;
        s.biteWait = 0.85;
        this.nextSearch = 0;
      }
    }
    contact(kind, forward, side, radius, age) {
      const { x: hipX, z: hipZ, yaw } = this.state;
      const { gameplay } = this.ctx;
      if (this.state.cooldown || gameplay.passengers.available < 2) return;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const x = hipX + sin * forward + cos * side, z = hipZ + cos * forward - sin * side;
      this.victim.x = x;
      this.victim.z = z;
      if (!gameplay.targetWalker(this.victim, true, true) || Math.hypot(this.victim.x - x, this.victim.z - z) > radius) return;
      const { x: riderX, z: riderZ } = this.victim;
      const unpaid = this.unpaidCount();
      if (!gameplay.hitWalkers(riderX, riderZ, riderX, riderZ, 1e-4, 1, true)) return;
      const pending = this.unpaidCount() === unpaid;
      const s = this.state;
      s.cooldown = lossCooldown - (s.age - attacks[kind].contact);
      s.nextKick = kind === "bite" ? 1 : 0;
      s.throwIndex = ((s.throwIndex ?? 0) + 1) % 20;
      s.throwX = riderX;
      s.throwZ = riderZ;
      s.throwYaw = yaw;
      s.throwHipX = hipX;
      s.throwHipZ = hipZ;
      s.throwPending = Number(pending);
      s.chainedCatch = Number(this.catchesKick());
      this.showLastHit(this.impact, age);
    }
    showLastHit(show, age) {
      const s = this.state;
      const kind = s.nextKick ? "bite" : "kick";
      show(kind, s.throwX, s.throwZ, age, s.throwYaw, !!s.throwPending, this.towardCamera(), this.catchesKick());
    }
    towardCamera() {
      return this.state.throwIndex % 5 === 2;
    }
    catchesKick() {
      const s = this.state;
      return !s.nextKick && (s.throwIndex % 4 === 2 || this.towardCamera());
    }
    unpaidCount() {
      let count = 0;
      for (const station of this.ctx.read.stations) count += station.unpaidWalkers;
      return count;
    }
    draw() {
      const s = this.state;
      const mode = s.phase === walking ? "walk" : s.phase === biting ? "bite" : s.phase === kicking ? "kick" : s.phase === caged ? "caged" : "escape";
      const clipTime = s.phase === biting ? Math.min(s.age, biteTiming.length) : s.age;
      this.pose(s.x, s.z, s.yaw, mode, s.phase === walking ? s.walk : clipTime);
    }
    end() {
      this.ctx.gameplay.offer();
    }
  };

  // src/lte/eventClass/dinosaur-breakout/DinosaurImpact.ts
  var impactSounds = {
    kick: [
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
  var ivory = new Color(16773055);
  var circle = Array.from({ length: 33 }, (_, i) => [Math.cos(i * Math.PI / 16), Math.sin(i * Math.PI / 16)]);
  var duration = { kick: 0.46, bite: 0.24 };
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
    positions = new BufferAttribute(new Float32Array(336 * 3), 3).setUsage(DynamicDrawUsage);
    colors = new BufferAttribute(new Float32Array(336 * 3), 3).setUsage(DynamicDrawUsage);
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
    kind = "kick";
    show(kind, x, z, age) {
      if (age >= duration[kind]) return;
      this.kind = kind;
      this.age = age;
      this.mesh.position.set(x, kind === "bite" ? 0.91 : 0.045, z);
      this.mesh.visible = true;
      this.material.depthTest = kind === "kick";
      this.update(0);
      if (age < 0.2) {
        this.screen.copy(this.mesh.position).project(this.ctx.scene.camera);
        this.ctx.audio.play(impactSounds[kind], Math.max(-0.75, Math.min(0.75, this.screen.x * 0.65)), kind);
      }
    }
    update(dt) {
      if (!this.mesh.visible) return;
      this.age += dt;
      if (this.age >= duration[this.kind]) {
        this.mesh.visible = false;
        return;
      }
      const camera = this.ctx.scene.camera;
      camera.updateWorldMatrix(true, false);
      this.right.setFromMatrixColumn(camera.matrixWorld, 0);
      this.up.setFromMatrixColumn(camera.matrixWorld, 1);
      const t = this.age / duration[this.kind];
      this.material.opacity = Math.min(1, (1 - t) * 3);
      this.count = 0;
      if (this.kind === "kick") this.kick(t);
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
    kick(t) {
      const spread = 1 - (1 - t) ** 2;
      const radius = 0.2 + 0.8 * spread;
      this.ring(radius, 0.15 - 0.08 * t, 0.025, ochre);
      for (let i = 0; i < 5; i++) {
        const angle = i * 2.4, distance = 0.16 + spread * (0.58 + i % 3 * 0.14);
        const x = Math.cos(angle) * distance, z = Math.sin(angle) * distance;
        const size = (0.13 + 0.08 * Math.sin(Math.PI * t)) * (1 - t * 0.4);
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
      for (let i = 0; i < 4; i++) {
        const [dx, dy] = circle[i * 8 + 3], inner = 0.27 + 0.32 * t, outer = inner + 0.18 * (1 - t);
        this.face(0, 0, 0, dx * inner - dy * 0.04, dy * inner + dx * 0.04, ivory);
        this.face(0, 0, 0, dx * outer, dy * outer, chalk);
        this.face(0, 0, 0, dx * inner + dy * 0.04, dy * inner - dx * 0.04, ivory);
      }
    }
    dispose() {
      this.mesh.removeFromParent();
      this.geometry.dispose();
      this.material.dispose();
    }
  };

  // src/lte/eventClass/dinosaur-breakout/ThrowDirection.ts
  var maxPitch = 65 * Math.PI / 180;
  var minimumForward = 1 / Math.tan(55 * Math.PI / 180);
  function throwSide(x, z, yaw) {
    return Math.sin(x * 2.1 + z + yaw) < 0 ? -1 : 1;
  }
  function lensPoint(out, camera, side, slide = 0) {
    camera.updateWorldMatrix(true, false);
    const projection = camera.projectionMatrix.elements;
    const size = Math.min(2 / projection[0], 2 / projection[5]) * 0.48;
    const nx = side * (0.14 + 0.08 * slide), ny = 0.1 - 1.85 * slide * slide;
    out.set(
      (nx - projection[12]) / projection[0],
      (ny - projection[13]) / projection[5],
      -camera.near - size * 0.49 - 0.6
    ).applyMatrix4(camera.matrixWorld);
    return size;
  }
  function throwDirection(out, camera, start, yaw, side, towardCamera) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    if (towardCamera) {
      lensPoint(out, camera, side);
      const dx = out.x - start.x, dy = out.y - start.y, dz = out.z - start.z;
      const horizontal = Math.hypot(dx, dz);
      const forward = horizontal > 1e-6 ? (dx * sin + dz * cos) / horizontal : 1;
      const lateral = horizontal > 1e-6 ? (dx * cos - dz * sin) / horizontal : 0;
      const heading = yaw + Math.atan2(lateral, Math.max(forward, minimumForward));
      const rear = Math.max(0, Math.min(1, (minimumForward - forward) / (1 + minimumForward)));
      const lift = rear * rear * (3 - 2 * rear);
      const directPitch = Math.min(maxPitch, Math.atan2(dy, horizontal));
      const pitch = directPitch + (maxPitch - directPitch) * lift;
      return out.set(Math.sin(heading) * Math.cos(pitch), Math.sin(pitch), Math.cos(heading) * Math.cos(pitch));
    }
    return out.set(5.2 * sin + 0.76 * side * cos, 5.75, 5.2 * cos - 0.76 * side * sin).normalize();
  }

  // src/lte/eventClass/dinosaur-breakout/DinosaurThrowAim.ts
  var DinosaurThrowAim = class {
    constructor(ctx, art) {
      this.ctx = ctx;
      this.art = art;
    }
    ctx;
    art;
    origin = { x: 0, z: 0, yaw: 0 };
    direction = new Vector3();
    release = new Vector3();
    lens = new Vector3();
    lastLens = new Vector3();
    hasRelease = false;
    aiming = false;
    side = 1;
    trackLens = false;
    timeToRelease = 0;
    begin([kind, x, z, age, yaw, , towardCamera, kickCatch], restoring) {
      this.clear();
      if (kind === "kick" && !kickCatch) return;
      const s = this.ctx.gameplay.state;
      this.origin.x = s.throwHipX ?? s.x;
      this.origin.z = s.throwHipZ ?? s.z;
      this.origin.yaw = yaw;
      this.side = throwSide(x, z, yaw);
      this.trackLens = towardCamera;
      this.timeToRelease = (kickCatch ? kickTiming.toRelease : biteTiming.hold) - age;
      this.aiming = true;
      if (restoring && this.timeToRelease <= 0 && Number.isFinite(s.launchX + s.launchY + s.launchZ)) {
        this.direction.set(s.launchX, s.launchY, s.launchZ);
        if (Number.isFinite(s.releaseX + s.releaseY + s.releaseZ)) {
          this.art.aimThrow(this.direction);
          this.release.set(s.releaseX, s.releaseY, s.releaseZ);
          this.hasRelease = true;
        } else this.cacheRelease();
      } else this.plan();
      if (restoring && this.timeToRelease < -biteTiming.recovery) this.finish();
    }
    plan() {
      const { camera } = this.ctx.scene;
      this.release.set(this.origin.x, 2, this.origin.z);
      throwDirection(this.direction, camera, this.release, this.origin.yaw, this.side, this.trackLens);
      this.cacheRelease();
      if (this.trackLens) {
        lensPoint(this.lastLens, camera, this.side);
        throwDirection(this.direction, camera, this.release, this.origin.yaw, this.side, true);
        this.cacheRelease();
      }
      const s = this.ctx.gameplay.state;
      s.launchX = this.direction.x;
      s.launchY = this.direction.y;
      s.launchZ = this.direction.z;
      if (this.hasRelease) {
        s.releaseX = this.release.x;
        s.releaseY = this.release.y;
        s.releaseZ = this.release.z;
      }
    }
    cacheRelease() {
      this.art.aimThrow(this.direction);
      this.hasRelease = this.art.mouthPosition(this.release, biteTiming.release, this.origin);
    }
    advance(dt) {
      if (!this.aiming || this.timeToRelease <= 0) return;
      if (this.trackLens) {
        lensPoint(this.lens, this.ctx.scene.camera, this.side);
        if (this.lens.distanceToSquared(this.lastLens) > 1e-8) this.plan();
      }
      this.timeToRelease -= dt;
    }
    mouthPosition(out, seconds) {
      if (seconds === biteTiming.release && this.hasRelease) {
        out.copy(this.release);
        return true;
      }
      return this.art.mouthPosition(out, seconds, seconds !== void 0 && this.hasRelease ? this.origin : void 0);
    }
    launchDirection(out) {
      if (!this.hasRelease) return false;
      out.copy(this.direction);
      return true;
    }
    finish() {
      if (!this.aiming) return;
      this.art.aimThrow(void 0);
      this.aiming = false;
    }
    clear() {
      this.finish();
      this.hasRelease = false;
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
      const duration2 = Math.max(automatic ? 2.5 : 1, cycleSeconds);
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
      age = Math.min(duration2, age + dt);
      if (age >= duration2 && saved[this.queuedKey]) {
        delete saved[this.queuedKey];
        saved[key] = 0;
      } else if (age >= duration2 && (automatic || state === "ready")) delete saved[key];
      else saved[key] = age;
      const dwell = Math.min(duration2 * 0.065, automatic ? 0.55 : 0.18);
      const drive = Math.min(duration2 * 0.42, 1.15);
      const u = Math.max(0, Math.min(1, (age - dwell) / drive, (duration2 - age) / drive));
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

  // src/lte/eventClass/dinosaur-breakout/ThrownPassenger.ts
  var lensStick = 0.53;
  var lensSlide = 0.87;
  var followThrough = 0.15;
  var approachSeconds = throwFlight.lens - followThrough;
  var bounceSeconds = 0.38;
  var fadeSeconds = 0.42;
  var lensThwap = [
    { waveform: "triangle", fromHz: 218, toHz: 64, attackMs: 2, decayMs: 92, gain: 0.059, delayMs: 0 },
    { waveform: "sine", noise: true, fromHz: 1850, toHz: 410, decayMs: 44, gain: 0.036, delayMs: 0 },
    { waveform: "sine", fromHz: 98, toHz: 171, decayMs: 68, gain: 0.019, delayMs: 35 }
  ];
  var clamp = (n) => Math.max(0, Math.min(1, n));
  var ease3 = (n) => {
    const t = clamp(n);
    return t * t * (3 - 2 * t);
  };
  function distanceToEdge(position, delta) {
    return Math.abs(delta) < 1e-7 ? Infinity : Math.max(0, (0.85 * Math.sign(delta) - position) / delta);
  }
  var ThrownPassenger = class {
    constructor(ctx, mouthPosition, releaseDirection) {
      this.ctx = ctx;
      this.mouthPosition = mouthPosition;
      this.releaseDirection = releaseDirection;
      const { scene } = ctx;
      this.paint = scene.paint(0.85);
      this.root.name = "Tossed passenger";
      this.root.visible = false;
      this.root.add(this.body);
      scene.root.add(this.root);
      scene.buildParts(() => {
        const ellipsoid = (parent, name, x, y, rx, ry, rz, cy = 0) => {
          const geometry = new SphereGeometry(1, 12, 8).scale(rx, ry, rz).translate(0, cy, 0);
          const part = scene.clay(geometry, this.paint);
          part.name = name;
          part.position.set(x, y, 0);
          parent.add(part);
          this.parts.push({ part, rx, ry, rz, cy });
          return part;
        };
        ellipsoid(this.body, "Head", 0, 0.35, 0.225, 0.225, 0.221);
        ellipsoid(this.body, "Torso", 0, 0, 0.185, 0.218, 0.146);
        for (const side of [-1, 1]) {
          const arm = ellipsoid(this.body, "Upper arm", side * 0.147, 0.105, 0.058, 0.105, 0.06, -0.075);
          const elbow = ellipsoid(arm, "Forearm", 0, -0.156, 0.048, 0.096, 0.055, -0.066);
          const leg = ellipsoid(this.body, "Thigh", side * 0.089, -0.148, 0.074, 0.111, 0.077, -0.079);
          const knee = ellipsoid(leg, "Shin", 0, -0.16, 0.063, 0.115, 0.072, -0.078);
          this.limbs.push({ side, arm, elbow, leg, knee });
        }
      });
    }
    ctx;
    mouthPosition;
    releaseDirection;
    root = new Group();
    body = new Group();
    parts = [];
    limbs = [];
    paint;
    start = new Vector3();
    release = new Vector3();
    socket = new Vector3();
    velocity = new Vector3();
    lens = new Vector3();
    age = 0;
    yaw = 0;
    side = 1;
    towardCamera = false;
    combo = false;
    kind = "bite";
    released = false;
    catchSampled = false;
    disposed = false;
    show(kind, x, z, yaw, pending, towardCamera, age, kickCatch = false) {
      if (this.disposed) return;
      this.kind = kind;
      this.combo = kind === "kick" && kickCatch;
      this.start.set(x, kind === "kick" ? 0.5 : 0.66, z);
      this.release.copy(this.start);
      this.yaw = yaw;
      this.side = throwSide(x, z, yaw);
      this.towardCamera = towardCamera;
      this.paint.color.set(pending ? this.ctx.skin.scene.sleepingHumanColor ?? "#a61927" : this.ctx.skin.scene.humanColor ?? "#424242");
      this.age = Math.max(0, age);
      this.released = this.catchSampled = false;
      this.root.visible = true;
      this.update(0);
    }
    update(dt) {
      if (!this.root.visible) return;
      const before = this.age;
      this.age += dt;
      const catchTime = this.combo ? kickTiming.toCatch : 0;
      const launchTime = this.combo ? kickTiming.toRelease : this.kind === "bite" ? biteTiming.hold : 0;
      const flight = this.towardCamera ? throwFlight.lens : this.kind === "bite" || this.combo ? throwFlight.ground : 1.12;
      const air = this.age - launchTime, after = air - flight;
      if (after >= (this.towardCamera ? lensStick + lensSlide : bounceSeconds + fadeSeconds)) {
        this.clear();
        return;
      }
      this.root.scale.setScalar(1);
      this.root.rotation.set(0, this.yaw, 0);
      if (air < 0) {
        const popping = this.age < catchTime;
        if ((!popping || !this.catchSampled) && this.mouthPosition(this.socket, popping ? biteTiming.contact : void 0)) {
          this.release.copy(this.socket);
          this.catchSampled = popping;
        }
        this.root.position.copy(this.release);
        let swing = 1;
        if (popping) {
          const u2 = clamp(this.age / catchTime);
          this.root.position.lerpVectors(this.start, this.release, u2);
          this.root.position.y += 5.8 * u2 * (1 - u2);
          swing = ease3(u2);
        }
        this.body.rotation.set(0.14 * swing, 0, this.side * swing * (1.17 + 0.13 * Math.sin(this.age * 13)));
        this.flail(this.age, 1, 0);
        return;
      }
      if (!this.released) {
        if (launchTime && this.mouthPosition(this.socket, biteTiming.release)) this.release.copy(this.socket);
        const camera = this.ctx.scene.camera;
        if (!launchTime || !this.releaseDirection?.(this.velocity))
          throwDirection(this.velocity, camera, this.release, this.yaw, this.side, this.towardCamera);
        this.velocity.normalize();
        let speed;
        if (this.towardCamera) {
          lensPoint(this.lens, camera, this.side);
          const directSpeed = 0.82 * this.release.distanceTo(this.lens) / flight;
          this.socket.copy(this.release).project(camera);
          this.lens.copy(this.release).add(this.velocity).project(camera).sub(this.socket);
          const room = Math.min(distanceToEdge(this.socket.x, this.lens.x), distanceToEdge(this.socket.y, this.lens.y));
          speed = Math.min(directSpeed, Math.max(3.8, room / (followThrough + approachSeconds / 3)));
        } else {
          const horizontal = Math.hypot(this.velocity.x, this.velocity.z);
          speed = Math.min(10, 4 / Math.max(0.01, horizontal));
        }
        this.velocity.multiplyScalar(speed);
        this.released = true;
      }
      const u = clamp(air / flight);
      const caughtRoll = launchTime ? this.side * 1.17 : 0;
      if (this.towardCamera) {
        this.lensPose(u, after, caughtRoll);
        if (dt > 0 && dt <= 0.25 && before < launchTime + flight && this.age >= launchTime + flight)
          this.ctx.audio.play(lensThwap, this.side * 0.14, "lensThwap");
      } else {
        const bounce = clamp(after / bounceSeconds), fade = ease3((after - bounceSeconds) / fadeSeconds);
        const t = u * flight;
        this.root.position.copy(this.release).addScaledVector(this.velocity, t);
        this.root.position.y -= (this.release.y + this.velocity.y * flight) * u * u;
        this.root.position.x += this.velocity.x * 0.145 * bounce;
        this.root.position.z += this.velocity.z * 0.145 * bounce;
        this.body.rotation.set(
          2 * Math.PI * u + 0.26 * Math.sin(Math.PI * bounce),
          0,
          caughtRoll * (1 - u) + this.side * (2.5 * Math.PI * u + 0.32 * Math.sin(Math.PI * bounce))
        );
        this.root.scale.setScalar(1 - fade);
        this.flail(this.age, 1 - ease3((u - 0.76) / 0.24), 0);
        if (u > 0.75) this.floorContact(after >= 0 ? 0.38 * 4 * bounce * (1 - bounce) : 0, after >= 0);
      }
    }
    flail(time, energy, spread) {
      for (const { side, arm, elbow, leg, knee } of this.limbs) {
        const swing = Math.sin(time * 14 + side * 1.4), kick = Math.cos(time * 12 - side);
        arm.rotation.set(0.36 * swing * energy, 0, side * (0.75 + 0.72 * swing * energy + 1.46 * spread));
        elbow.rotation.set(-0.26 * energy, 0, side * (0.35 + (0.66 + 0.53 * kick) * energy));
        leg.rotation.set(kick * 0.92 * energy, 0, side * (0.26 + 0.27 * swing * energy + 0.55 * spread));
        knee.rotation.set(0.2 + (0.65 + 0.56 * swing) * energy, 0, side * 0.1);
      }
    }
    /** On the lens the same rider is flattened and splayed in camera space. It has no HUD hit target. */
    lensPose(u, after, caughtRoll) {
      const camera = this.ctx.scene.camera;
      const slide = clamp((after - lensStick) / lensSlide);
      const size = lensPoint(this.lens, camera, this.side, slide);
      const t = u * throwFlight.lens;
      if (t <= followThrough) {
        this.root.position.copy(this.release).addScaledVector(this.velocity, t);
      } else {
        const s = clamp((t - followThrough) / approachSeconds), back = 1 - s;
        const lensWeight = s * s * (3 * back * 0.64 + s);
        const impulseTime = followThrough * (1 - lensWeight) + approachSeconds * back * back * s;
        this.root.position.lerpVectors(this.release, this.lens, lensWeight).addScaledVector(this.velocity, impulseTime);
      }
      this.root.quaternion.slerp(camera.quaternion, ease3(u));
      const scale = 1 + (size - 1) * u * (0.22 + 0.78 * u * u);
      const flatten = ease3((u - 0.84) / 0.16);
      const impact = after < 0 ? 0 : Math.max(0, 1 - after / 0.18);
      this.root.scale.set(scale * (1 + 0.24 * impact), scale * (1 - 0.17 * impact), scale * (1 - 0.82 * flatten));
      this.body.rotation.set(
        2 * Math.PI * u,
        0,
        caughtRoll * (1 - u) + this.side * ((2 * Math.PI + 0.16) * u + 0.3 * slide)
      );
      this.flail(this.age, 1 - flatten, flatten);
    }
    floorContact(clearance, landed) {
      this.root.updateWorldMatrix(true, true);
      let bottom = Infinity;
      for (const { part, rx, ry, rz, cy } of this.parts) {
        const m = part.matrixWorld.elements;
        const radius = Math.hypot(m[1] * rx, m[5] * ry, m[9] * rz);
        bottom = Math.min(bottom, m[13] + m[5] * cy - radius);
      }
      if (landed || bottom < 0.012) this.root.position.y += 0.012 + clearance - bottom;
    }
    clear() {
      this.root.visible = false;
    }
    dispose() {
      this.clear();
      this.disposed = true;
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
    const aim = new DinosaurThrowAim(ctx, art);
    const rider = new ThrownPassenger(ctx, (out, seconds) => aim.mouthPosition(out, seconds), (out) => aim.launchDirection(out));
    let ready = false;
    let contact;
    const encounter = new DinosaurEncounter(ctx, (x, z, yaw, mode, seconds) => {
      art.pose(x, z, yaw, mode, seconds);
      if (mode === "caged") {
        rider.clear();
        aim.clear();
        impacts.mesh.visible = false;
        contact = void 0;
      }
    }, config.cageSeconds, (...args) => {
      const [kind, x, z, age] = args;
      impacts.show(kind, x, z, age);
      contact = args;
      aim.begin(args, false);
    }, () => aim.finish());
    function showRider() {
      if (!contact) return;
      const [kind, x, z, age, yaw, pending, towardCamera, kickCatch] = contact;
      rider.show(kind, x, z, yaw, pending, towardCamera, age, kickCatch);
      contact = void 0;
    }
    return {
      audioPreviews: { ...impactSounds, lensThwap },
      ready: Promise.all([art.ready, stations.ready]).then(() => {
        ready = true;
        if (contact) {
          aim.begin(contact, true);
          encounter.update(0);
          showRider();
        }
      }),
      onStart: () => encounter.resume(),
      onResume: () => encounter.resume((...args) => {
        contact = args;
        if (ready) aim.begin(args, true);
      }),
      update(dt) {
        if (!ready) return;
        stations.update(dt);
        impacts.update(dt);
        aim.advance(dt);
        encounter.update(dt);
        if (contact) showRider();
        else rider.update(dt);
      },
      onEnd() {
        encounter.end();
        rider.clear();
        impacts.mesh.visible = false;
      },
      dispose() {
        rider.dispose();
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