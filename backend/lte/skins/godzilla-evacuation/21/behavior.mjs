export const apiVersion = 1;
export function bind(host) {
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

  // src/lte/eventClass/godzilla-evacuation/index.ts
  var index_exports = {};
  __export(index_exports, {
    createEvent: () => createEvent
  });

  // event-host:three/addons/loaders/GLTFLoader.js
  var { GLTFLoader } = host["three/addons/loaders/GLTFLoader.js"];

  // event-host:three/webgpu
  var { AnimationMixer, Bone, Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Frustum, Group, LinearFilter, LoopOnce, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardMaterial, SkinnedMesh, SphereGeometry, TSL, Vector3 } = host["three/webgpu"];

  // src/lte/eventClass/godzilla-evacuation/BreathEffects.ts
  var halo = [
    [-1, 0.013, 0.14, 1, 0],
    [-0.57, 8e-3, 0.18, 1, 0.15],
    [-0.2, 8e-3, 0.34, 1, 0.58],
    [-0.055, 0.1, 0.74, 1, 0.94],
    [0, 0.84, 1, 1, 1],
    [0.055, 0.1, 0.74, 1, 0.94],
    [0.2, 8e-3, 0.34, 1, 0.58],
    [0.57, 8e-3, 0.18, 1, 0.15],
    [1, 0.013, 0.14, 1, 0]
  ];
  var ray = [
    [-1, 0.02, 0.15, 1, 0],
    [-0.65, 0.015, 0.2, 1, 0.32],
    [-0.36, 0.018, 0.46, 1, 0.93],
    [-0.2, 0.4, 0.91, 1, 1],
    [0, 1, 1, 1, 1],
    [0.2, 0.4, 0.91, 1, 1],
    [0.36, 0.018, 0.46, 1, 0.93],
    [0.65, 0.015, 0.2, 1, 0.32],
    [1, 0.02, 0.15, 1, 0]
  ];
  var ember = [
    [-1, 0.03, 0.32, 1, 0],
    [0, 0.62, 0.94, 1, 1],
    [1, 0.03, 0.32, 1, 0]
  ];
  var scorch = [
    [-1, 0.055, 0.049, 0.075, 0],
    [-0.3, 0.045, 0.035, 0.057, 0.48],
    [0.32, 0.035, 0.038, 0.051, 0.79],
    [1, 0.035, 0.038, 0.051, 0]
  ];
  var ramps = [halo, ray, ember, scorch];
  var rampWidth = 256;
  function gradientTexture() {
    const bytes = new Uint8Array(rampWidth * ramps.length * 4);
    ramps.forEach((stops, row) => {
      let next = 1;
      for (let i = 0; i < rampWidth; i++) {
        const u = 2 * i / (rampWidth - 1) - 1;
        while (next < stops.length - 1 && u > stops[next][0]) next++;
        const a = stops[next - 1], b = stops[next];
        const t = (u - a[0]) / (b[0] - a[0]);
        for (let k = 1; k <= 4; k++)
          bytes[4 * (row * rampWidth + i) + k - 1] = Math.round(255 * (a[k] + t * (b[k] - a[k])));
      }
    });
    const map = new DataTexture(bytes, rampWidth, ramps.length);
    map.minFilter = map.magFilter = LinearFilter;
    map.needsUpdate = true;
    return map;
  }
  var fireStart = 2.63;
  var impactTime = 2.79;
  var breathDamageRadius = 2.8;
  var damageSeconds = 1.45;
  var capSteps = 24;
  var footprintPoints = 2 * (capSteps + 1);
  var beamRelease = 4.49;
  var beamFadeEnd = beamRelease + 0.24;
  var clamp = (x) => Math.min(1, Math.max(0, x));
  function ease(a, b, x) {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }
  function plateCharge(index, count, t) {
    const arrival = 0.22 + 1.95 * index / Math.max(1, count - 1);
    return ease(arrival, arrival + 0.28, t) * (1 - ease(4.35 + index * 0.018, 5.35 + index * 0.018, t));
  }
  var BreathEffects = class {
    geometry = new BufferGeometry();
    points;
    uv;
    strengths;
    indices;
    used = 0;
    count = 0;
    side = new Vector3();
    tangent = new Vector3();
    view = new Vector3();
    path = Array.from({ length: 65 }, () => new Vector3());
    end = new Vector3();
    cross = new Vector3();
    up = new Vector3();
    mesh;
    constructor(output, crestRows) {
      const vertices = 3 * (crestRows + 5 * 49 + footprintPoints + 1 + 19 + 2 * 29 + 20 * 2);
      this.points = new Float32Array(vertices * 3);
      this.uv = new Float32Array(vertices * 2);
      this.strengths = new Float32Array(vertices);
      this.indices = new Uint16Array(vertices * 4);
      for (const [name, array, size] of [
        ["position", this.points, 3],
        ["uv", this.uv, 2],
        ["strength", this.strengths, 1]
      ]) {
        this.geometry.setAttribute(name, new BufferAttribute(array, size).setUsage(DynamicDrawUsage));
      }
      this.geometry.setIndex(new BufferAttribute(this.indices, 1).setUsage(DynamicDrawUsage));
      const mat = new MeshBasicNodeMaterial({
        map: gradientTexture(),
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true
      });
      mat.opacityNode = TSL.attribute("strength", "float");
      mat.outputNode = output;
      this.mesh = new Mesh(this.geometry, mat);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 4;
    }
    begin(viewDirection) {
      this.used = 0;
      this.count = 0;
      this.view.copy(viewDirection);
    }
    strip(path, n, width, alpha, rails, closed = false, ground = false, bias = 0, radialCenter) {
      if (alpha <= 2e-3 || width <= 0) return;
      const rows = closed ? n + 1 : n, v = (ramps.indexOf(rails) + 0.5) / ramps.length, first = this.used;
      for (let i = 0; i < rows; i++) {
        const k = i % n, p = path[k];
        const prev = path[closed ? (k + n - 1) % n : Math.max(0, k - 1)], next = path[closed ? (k + 1) % n : Math.min(n - 1, k + 1)];
        this.tangent.subVectors(next, prev).normalize();
        if (radialCenter) this.side.subVectors(p, radialCenter).normalize();
        else if (ground) this.side.set(-this.tangent.z, 0, this.tangent.x).normalize();
        else this.side.crossVectors(this.view, this.tangent).normalize();
        for (let edge = 0; edge < 3; edge++) {
          const j = this.used++, d = (edge - 1) * width;
          this.points[j * 3] = p.x + this.side.x * d + this.view.x * bias;
          this.points[j * 3 + 1] = p.y + this.side.y * d + this.view.y * bias;
          this.points[j * 3 + 2] = p.z + this.side.z * d + this.view.z * bias;
          this.uv[j * 2] = (0.5 + edge * 0.5 * (rampWidth - 1)) / rampWidth;
          this.uv[j * 2 + 1] = v;
          this.strengths[j] = alpha;
        }
        if (!i) continue;
        for (let column = 0; column < 2; column++) {
          const a = first + (i - 1) * 3 + column, b = a + 3;
          this.indices[this.count++] = a;
          this.indices[this.count++] = b;
          this.indices[this.count++] = a + 1;
          this.indices[this.count++] = a + 1;
          this.indices[this.count++] = b;
          this.indices[this.count++] = b + 1;
        }
      }
    }
    dorsal(points, power, index) {
      const width = (0.074 + index * 48e-4) * (1 + 1.4 * power);
      this.strip(points, points.length, width, 0.8 + 0.2 * power, halo, true, false, 0.013);
    }
    ring(center, r, w, alpha, rails) {
      for (let i = 0; i < 48; i++) {
        const a = Math.PI * 2 * i / 48;
        this.path[i].set(center.x + r * Math.cos(a), center.y + 0.014, center.z + r * Math.sin(a));
      }
      this.strip(this.path, 48, w, alpha, rails, true, true);
    }
    damageOutline(start, end, age) {
      const strength = 1 - ease(0.38, damageSeconds, age);
      if (strength <= 0) return;
      const heading = Math.atan2(end.z - start.z, end.x - start.x);
      for (let i = 0; i <= capSteps; i++) {
        const angle = heading - Math.PI / 2 + Math.PI * i / capSteps;
        const dx = breathDamageRadius * Math.cos(angle), dz = breathDamageRadius * Math.sin(angle);
        this.path[i].set(end.x + dx, end.y + 0.014, end.z + dz);
        this.path[capSteps + 1 + i].set(start.x - dx, start.y + 0.014, start.z - dz);
      }
      this.strip(this.path, footprintPoints, 0.1 + 0.12 * strength, strength, ray, true, true);
    }
    breath(t, muzzle, aim, hit, ground, lip) {
      if (t < 1.82) return;
      this.cross.subVectors(lip[0], muzzle).normalize();
      this.up.crossVectors(aim, this.cross).normalize();
      const gathering = ease(1.82, 2.55, t) * (1 - ease(fireStart, fireStart + 0.2, t));
      if (gathering > 1e-3) {
        const radius = muzzle.distanceTo(lip[0]);
        this.strip(lip, lip.length, radius * 0.24, gathering, ray, true, false, 9e-3, muzzle);
        for (let i = 0; i < 9; i++) {
          const u = (t * 1.7 + i * 0.618) % 1, a = i * 2.4 + t;
          this.path[0].copy(muzzle).addScaledVector(this.cross, Math.cos(a) * (0.12 + 0.42 * u)).addScaledVector(this.up, Math.sin(a) * (0.12 + 0.42 * u)).addScaledVector(aim, 0.22 * u);
          this.path[1].copy(this.path[0]).lerp(muzzle, 0.28);
          this.strip(this.path, 2, 0.025, gathering * Math.sin(u * Math.PI), ember);
        }
      }
      const intensity = ease(fireStart, fireStart + 0.08, t) * (1 - ease(beamRelease, beamFadeEnd, t));
      if (intensity > 1e-3) {
        const reach = ease(fireStart, impactTime, t);
        this.end.copy(muzzle).lerp(hit, reach);
        for (let j = 0; j <= 18; j++) this.path[j].copy(muzzle).lerp(this.end, j / 18);
        this.strip(this.path, 19, (0.21 + 0.018 * Math.sin(t * 32)) * intensity, 1, ray);
        for (let k = 0; k < 2; k++) {
          for (let j = 0; j <= 28; j++) {
            const u = j / 28, a = u * 15 - t * 16 + k * Math.PI, r = (0.048 + 0.078 * u) * Math.sin(u * Math.PI);
            this.path[j].copy(muzzle).lerp(this.end, u).addScaledVector(this.cross, Math.cos(a) * r).addScaledVector(this.up, Math.sin(a) * r);
          }
          this.strip(this.path, 29, 0.022 * intensity, 0.84, ember);
        }
      }
      if (t < impactTime) return;
      const age = t - impactTime;
      this.ring(ground, 0.48, 0.4, ease(0, 0.18, age) * 0.84, scorch);
      for (let i = 0; i < 3; i++) {
        const p = (age - i * 0.17) / 0.73;
        if (p > 0 && p < 1) this.ring(ground, 0.12 + p * (1.1 + i * 0.12), 0.08 * (1 - p) + 0.02, 1 - p, ray);
      }
      if (intensity > 0.01) this.ring(ground, 0.18, 0.18, intensity, ray);
      for (let i = 0; i < 20; i++) {
        const life = age - i * 0.012;
        if (life <= 0 || life > 0.8) continue;
        const a = i * 2.4, speed = 1.1 + i % 4 * 0.35, vertical = 1.9 + i % 5 * 0.37;
        for (let k = 0; k < 2; k++) {
          const f = Math.max(0, life - k * 0.052);
          this.path[k].set(
            ground.x + Math.cos(a) * speed * f,
            ground.y + 0.04 + Math.max(0, vertical * f - 4.3 * f * f),
            ground.z + Math.sin(a) * speed * f
          );
        }
        this.strip(this.path, 2, 0.034, 1 - life / 0.8, ember);
      }
    }
    finish() {
      this.geometry.setDrawRange(0, this.count);
      for (const attr of [
        this.geometry.getAttribute("position"),
        this.geometry.getAttribute("uv"),
        this.geometry.getAttribute("strength"),
        this.geometry.index
      ]) {
        const buffer = attr;
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, buffer === this.geometry.index ? this.count : this.used * buffer.itemSize);
        buffer.needsUpdate = true;
      }
    }
    dispose() {
      this.geometry.dispose();
      this.mesh.material.map?.dispose();
      this.mesh.material.dispose();
    }
  };

  // src/lte/eventClass/godzilla-evacuation/MonsterPerformance.ts
  var temporary = new Matrix4();
  var MonsterPerformance = class {
    root = new Group();
    mesh;
    material;
    fx;
    mixer;
    walk;
    breath;
    walkLength;
    breathLength;
    mouthIndex;
    groundHit = new Vector3();
    muzzle = new Vector3();
    aim = new Vector3();
    frustum = new Frustum();
    worldBounds = new Box3();
    bodyBounds = new Box3();
    breathBounds = new Box3();
    rimIndices;
    rim;
    localImpactStart = new Vector3();
    liveHit = new Vector3();
    viewDirection = new Vector3();
    local = new Matrix4();
    crests;
    neck;
    animatedNeck = this.root.quaternion.clone();
    liftRotation = this.root.quaternion.clone();
    liftAxis = new Vector3();
    lifted = false;
    port;
    forward;
    chargeTime = TSL.uniform(-1);
    originalMap;
    bakedNormals;
    constructor(file, output) {
      const model = file.scene.getObjectByProperty("isSkinnedMesh", true);
      if (!(model instanceof SkinnedMesh) || !(model.material instanceof MeshStandardMaterial) || !model.material.map)
        throw Error("Expected the painted monster skin.");
      this.mesh = model;
      this.rimIndices = model.userData.mouthRim;
      if (this.rimIndices?.length !== 24) throw Error("Missing animated mouth rim");
      this.rim = this.rimIndices.map(() => new Vector3());
      this.originalMap = model.material.map;
      this.bakedNormals = model.material.normalMap;
      this.mouthIndex = model.morphTargetDictionary["Round mouth"];
      this.material = new MeshPhysicalNodeMaterial({
        vertexColors: true,
        roughness: model.material.roughness,
        specularIntensity: 0.48,
        map: this.originalMap,
        normalMap: this.bakedNormals,
        normalScale: model.material.normalScale.clone()
      });
      const index = model.skeleton.bones.map((b) => b.name);
      const skeleton = model.skeleton;
      const rig = file.scene.getObjectByName("Monster_rig") ?? file.scene.children.find((o) => o.userData.crestOutlines);
      const outlines = JSON.parse(rig.userData.crestOutlines);
      const phase = new Float32Array(model.geometry.attributes.position.count).fill(3);
      this.crests = outlines.map((plate, i) => {
        const k = index.indexOf(plate.bone), bone = skeleton.bones[k];
        const rest = plate.points.map(
          (p) => new Vector3(...p).applyMatrix4(skeleton.boneInverses[k])
        );
        const owner = model.geometry.attributes.skinIndex;
        for (let v = 0; v < owner.count; v++) if (owner.getX(v) === k) phase[v] = i / (outlines.length - 1);
        return { bone, rest, current: rest.map(() => new Vector3()) };
      });
      model.geometry.setAttribute("crestPhase", new Float32BufferAttribute(phase, 1));
      const painted = TSL.attribute("color", "vec3"), order = TSL.attribute("crestPhase", "float");
      const start = order.mul(1.95).add(0.22);
      const energy = TSL.smoothstep(start, start.add(0.28), this.chargeTime).mul(
        TSL.float(1).sub(TSL.smoothstep(4.4, 5.4, this.chargeTime))
      );
      const rim = painted.b.sub(painted.r).smoothstep(0.12, 0.5);
      this.material.emissiveNode = TSL.vec3(0.05, 0.48, 1).mul(rim.mul(1.1).add(energy.mul(0.54))).mul(order.lessThanEqual(1).toFloat());
      this.material.outputNode = output;
      model.material.dispose();
      model.material = this.material;
      this.root.add(file.scene);
      this.root.updateMatrixWorld(true);
      this.neck = skeleton.bones[index.indexOf("Neck")];
      this.port = skeleton.bones[index.indexOf("Muzzle")];
      this.forward = skeleton.bones[index.indexOf("BeamAxis")];
      this.mixer = new AnimationMixer(file.scene);
      const walk = file.animations.find((a) => a.name === "Heavy walk"), breath = file.animations.find((a) => a.name === "Atomic breath");
      this.walkLength = walk.duration;
      this.breathLength = breath.duration;
      this.walk = this.mixer.clipAction(walk).setLoop(LoopOnce, 1).play();
      this.breath = this.mixer.clipAction(breath).setLoop(LoopOnce, 1).play();
      this.walk.paused = this.breath.paused = true;
      this.fx = new BreathEffects(
        output,
        this.crests.reduce((rows, crest) => rows + crest.rest.length + 1, 0)
      );
      this.root.add(this.fx.mesh);
      this.pose(0, impactTime, 1, 0);
      this.local.copy(this.root.matrixWorld).invert();
      this.aimAtGround();
      this.groundHit.copy(this.liveHit);
      model.geometry.computeBoundingBox();
      this.bodyBounds.copy(model.geometry.boundingBox).expandByScalar(0.8);
      this.breathBounds.set(this.groundHit, this.groundHit).expandByScalar(2).union(this.bodyBounds);
      model.frustumCulled = false;
      this.pose(0, 0, 0, 0);
    }
    pose(walkTime, breathTime, attackWeight, walkWeight) {
      if (this.lifted) {
        this.neck.quaternion.copy(this.animatedNeck);
        this.lifted = false;
      }
      this.walk.time = walkTime;
      this.breath.time = breathTime;
      this.walk.setEffectiveWeight(walkWeight);
      this.breath.setEffectiveWeight(attackWeight);
      this.mixer.update(0);
      this.root.updateWorldMatrix(true, true);
    }
    liftSnout(angle) {
      const port = this.port.matrixWorld.elements, forward = this.forward.matrixWorld.elements;
      this.liftAxis.set(port[14] - forward[14], 0, forward[12] - port[12]).normalize();
      this.neck.parent.getWorldQuaternion(this.liftRotation).invert();
      this.liftAxis.applyQuaternion(this.liftRotation);
      this.animatedNeck.copy(this.neck.quaternion);
      this.neck.quaternion.premultiply(this.liftRotation.setFromAxisAngle(this.liftAxis, angle));
      this.neck.updateWorldMatrix(false, true);
      this.lifted = true;
    }
    aimAtGround() {
      this.mesh.updateMatrixWorld(true);
      temporary.multiplyMatrices(this.local, this.mesh.matrixWorld);
      this.muzzle.setFromMatrixPosition(this.port.matrixWorld).applyMatrix4(this.local);
      this.aim.setFromMatrixPosition(this.forward.matrixWorld).applyMatrix4(this.local).sub(this.muzzle).normalize();
      this.muzzle.set(0, 0, 0);
      for (let i = 0; i < this.rim.length; i++) {
        const p = this.mesh.getVertexPosition(this.rimIndices[i], this.rim[i]).applyMatrix4(temporary);
        this.muzzle.add(p);
      }
      this.muzzle.multiplyScalar(1 / this.rim.length);
      const distance = Math.min(14, this.muzzle.y / Math.max(0.05, -this.aim.y));
      this.liveHit.copy(this.muzzle).addScaledVector(this.aim, distance);
      this.liveHit.y = 0.018;
    }
    /** Times are local to the baked clips. A negative breath time selects locomotion. */
    sample(camera, walkTime, attack, walkWeight = 1, mouth = 0, target, snoutLift = 0, impactStart) {
      this.root.updateWorldMatrix(true, false);
      camera.updateWorldMatrix(true, false);
      this.frustum.setFromProjectionMatrix(
        temporary.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        camera.coordinateSystem,
        camera.reversedDepth
      );
      this.worldBounds.copy(attack < 0 ? this.bodyBounds : this.breathBounds).applyMatrix4(this.root.matrixWorld);
      if (target && attack >= 0) this.worldBounds.expandByPoint(target);
      if (impactStart) this.worldBounds.expandByPoint(impactStart).expandByScalar(breathDamageRadius);
      const visible = this.root.visible && this.frustum.intersectsBox(this.worldBounds);
      this.mesh.visible = this.fx.mesh.visible = visible;
      if (!visible) return;
      const attackWeight = ease(0, 0.54, attack) * (1 - ease(this.breathLength - 0.5, this.breathLength, attack));
      this.pose(walkTime, Math.max(0, attack), attackWeight, (1 - attackWeight) * walkWeight);
      if (snoutLift > 0) this.liftSnout(snoutLift);
      if (attack < 0) this.mesh.morphTargetInfluences[this.mouthIndex] = mouth;
      this.chargeTime.value = attack;
      this.local.copy(this.root.matrixWorld).invert();
      if (attack >= 1.82) {
        this.aimAtGround();
        if (target) this.liveHit.copy(target).applyMatrix4(this.local);
      }
      camera.getWorldDirection(this.viewDirection).negate().transformDirection(this.local);
      this.fx.begin(this.viewDirection);
      this.crests.forEach((c, i) => {
        temporary.multiplyMatrices(this.local, c.bone.matrixWorld);
        c.current.forEach((p, j) => p.copy(c.rest[j]).applyMatrix4(temporary));
        this.fx.dorsal(c.current, plateCharge(i, this.crests.length, attack), i);
      });
      if (attack >= 1.82) this.fx.breath(attack, this.muzzle, this.aim, this.liveHit, target ? this.liveHit : this.groundHit, this.rim);
      if (impactStart) this.fx.damageOutline(this.localImpactStart.copy(impactStart).applyMatrix4(this.local), this.liveHit, attack - impactTime);
      this.fx.finish();
    }
    hitTest(raycaster) {
      if (!this.mesh.visible || !raycaster.ray.intersectsBox(this.worldBounds)) return false;
      this.mesh.computeBoundingSphere();
      return raycaster.intersectObject(this.mesh, false).length > 0;
    }
    bake(enabled) {
      this.material.map = enabled ? this.originalMap : null;
      this.material.normalMap = enabled ? this.bakedNormals : null;
      this.material.needsUpdate = true;
    }
    bonePosition(name, out) {
      const b = this.mesh.skeleton.getBoneByName(name);
      return out.setFromMatrixPosition(b.matrixWorld).applyMatrix4(this.local);
    }
    dispose() {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.mixer.getRoot());
      this.fx.dispose();
      this.material.dispose();
      for (const texture of [this.originalMap, this.bakedNormals]) {
        if (!texture) continue;
        texture.dispose();
        if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) texture.image.close();
      }
      this.mesh.geometry.dispose();
      this.mesh.skeleton.dispose();
    }
  };

  // src/lte/eventClass/godzilla-evacuation/MonsterActor.ts
  function loadMonster({ scene, asset }) {
    let actor;
    let disposed = false;
    const bytes = asset("monster");
    const ready = new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, "").then((file) => {
      const monster = new MonsterPerformance(file, scene.output);
      if (disposed) {
        monster.dispose();
        throw Error("Monster was unloaded during preparation.");
      }
      actor = monster;
      scene.root.add(monster.root);
      return monster;
    });
    return {
      ready,
      dispose() {
        disposed = true;
        actor?.root.removeFromParent();
        actor?.dispose();
        actor = void 0;
      }
    };
  }

  // src/lte/eventClass/godzilla-evacuation/PaintedGeometry.ts
  function block(x, y, z, w, h, d, color) {
    return { geometry: new BoxGeometry(w, h, d).translate(x, y, z), color };
  }
  function combine(solids) {
    const positions = [], colors = [];
    for (const { geometry, color } of solids) {
      const g2 = geometry.index ? geometry.toNonIndexed() : geometry;
      const pos = g2.getAttribute("position"), tint = new Color(color);
      for (let i = 0; i < pos.count; i++) {
        positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        colors.push(tint.r, tint.g, tint.b);
      }
      if (g2 !== geometry) g2.dispose();
      geometry.dispose();
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(positions, 3));
    g.setAttribute("color", new Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }
  function oval(x, y, z, rx, ry, rz, color) {
    return { geometry: new SphereGeometry(1, 10, 6).scale(rx, ry, rz).translate(x, y, z), color };
  }

  // src/lte/eventClass/godzilla-evacuation/FighterModel.ts
  var alloy = 10269890;
  var midnight = 3427938;
  var vermilion = 14963239;
  function wing(sections, side, colors) {
    const solids = [];
    for (let i = 1; i < sections.length; i++) {
      const points = [];
      for (const [span, front, back, y] of sections.slice(i - 1, i + 1)) {
        points.push(front, y, side * span, front * 0.65 + back * 0.35, y + 0.055, side * span, back, y, side * span);
      }
      const indices = [0, 1, 3, 1, 4, 3, 1, 2, 4, 2, 5, 4, 0, 3, 2, 2, 3, 5];
      if (side < 0) indices.reverse();
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
      geometry.setIndex(indices);
      solids.push({ geometry, color: colors[i - 1] });
    }
    return solids;
  }
  function body(sections, color, side = 0) {
    const points = [], indices = [];
    const facets = 10;
    for (const [x, width, height, y] of sections) {
      for (let i = 0; i < facets; i++) {
        const a = i * 2 * Math.PI / facets;
        points.push(x, y + height * Math.cos(a), side + width * Math.sin(a));
      }
    }
    for (let row = 1; row < sections.length; row++) {
      for (let i = 0; i < facets; i++) {
        const a = (row - 1) * facets + i, b = (row - 1) * facets + (i + 1) % facets;
        indices.push(a, b, a + facets, b, b + facets, a + facets);
      }
    }
    const end = (sections.length - 1) * facets;
    for (let i = 1; i < facets - 1; i++) indices.push(0, i + 1, i, end, end + i, end + i + 1);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
    geometry.setIndex(indices);
    return { geometry, color };
  }
  function fighterModel() {
    const solids = [
      body([[-1.3, 0.21, 0.15, 0.02], [-0.77, 0.37, 0.23, 0.03], [0.31, 0.32, 0.23, 0.08], [1.04, 0.2, 0.16, 0.09], [1.66, 0.022, 0.026, 0.07]], alloy),
      oval(0.44, 0.24, 0, 0.53, 0.21, 0.2, midnight),
      oval(0.47, 0.28, 0, 0.41, 0.19, 0.16, 6930650)
    ];
    for (const side of [-1, 1]) {
      solids.push(...wing([
        [0.16, 0.66, -0.94, 0.04],
        [0.5, 0.31, -1.01, 0.04],
        [1.13, -0.33, -0.96, 0.06],
        [1.25, -0.43, -0.94, 0.07],
        [1.46, -0.64, -0.89, 0.08]
      ], side, [alloy, alloy, vermilion, midnight]));
      solids.push(...wing([[0.17, -0.75, -1.47, 0.09], [0.72, -1.18, -1.52, 0.13]], side, [midnight]));
      const fins = wing([[0, -0.47, -1.31, 0], [0.5, -0.86, -1.35, 0], [0.69, -1.03, -1.32, 0]], 1, [midnight, vermilion]);
      for (const fin of fins) fin.geometry.rotateX(-Math.PI / 2 + side * 0.28).translate(0, 0.14, side * 0.27);
      const z = side * 0.32;
      solids.push(
        ...fins,
        body([[-1.39, 0.15, 0.14, 0], [-1.12, 0.21, 0.2, 0.015], [0.17, 0.16, 0.145, -0.035]], midnight, z),
        body([[-1.405, 0.1, 0.09, 0], [-1.39, 0.11, 0.1, 0]], 16753996, z)
      );
    }
    return combine(solids);
  }

  // src/lte/eventClass/godzilla-evacuation/FighterStrike.ts
  function dustRing() {
    const vertices = [];
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 4; j++) {
        const a = (i + j * 0.19) * Math.PI / 4, b = a + 0.19 * Math.PI / 4;
        const width = 0.11 * Math.sin(Math.PI * (j + 0.5) / 4);
        for (const [angle, r, y] of [[a, 1, 0], [a, 1 - width, width], [b, 1, 0], [b, 1, 0], [a, 1 - width, width], [b, 1 - width, width]])
          vertices.push(Math.cos(angle) * r, y, Math.sin(angle) * r);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    return combine([{ geometry, color: 15254939 }]);
  }
  function plume(smoke) {
    const lobes = [oval(0, 0.1, 0, 0.39, 0.64, 0.39, smoke ? 6908280 : 16770969)];
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4, high = i / 6, spread = 0.53 - high * 0.28, size = 0.34 + 0.12 * high;
      lobes.push(oval(
        Math.cos(a) * spread,
        high * 0.9,
        Math.sin(a) * spread,
        size,
        size * (smoke ? 1 : 1.35),
        size,
        (smoke ? [7829381, 10064793, 6908019] : [16087080, 16758327, 16764755])[i % 3]
      ));
    }
    return combine(lobes);
  }
  var fighterFormation = [
    { side: 0, lag: 0 },
    { side: -1, lag: 0.23 },
    { side: 1, lag: 0.41 }
  ];
  var fighterImpactTime = 1.72;
  var FighterStrike = class {
    flight;
    constructor(part) {
      this.flight = fighterFormation.map(({ side, lag }) => {
        const jet = part(fighterModel());
        const bomb = part(combine([oval(0, 0, 0, 0.28, 0.12, 0.12, 3427938), oval(-0.19, 0, 0, 0.09, 0.14, 0.14, 15308616)]));
        const fire = part(plume(false)), smoke = part(plume(true)), ring = part(dustRing());
        jet.visible = bomb.visible = fire.visible = smoke.visible = ring.visible = false;
        return { jet, bomb, fire, smoke, ring, side, lag };
      });
    }
    fly(time, point) {
      for (const { jet, bomb, fire, smoke, ring, side, lag } of this.flight) {
        const t = time - lag;
        const x = point.x + side * 0.85, z = point.z + side * 1.5;
        const spread = side * 0.85;
        jet.visible = t >= -0.42 && t < 3.6;
        if (jet.visible) {
          const exit = Math.max(0, t - 1.54);
          jet.position.set(x + (t - 1.46) * 10.5, 4.15 + exit * exit * 0.98, z + spread + side * exit * exit * 0.92);
          jet.rotation.set(side * (0.07 + 0.48 * ease(1.45, 2.6, t)), -Math.atan(side * exit * 1.84 / 10.5), Math.atan(exit * 1.96 / 10.5), "YXZ");
        }
        bomb.visible = t >= 1.03 && t < fighterImpactTime;
        if (bomb.visible) {
          const u = (t - 1.03) / 0.69;
          bomb.position.set(x - 4.515 * (1 - u), 0.15 + 3.84 * (1 - u * u), z + spread * (1 - u));
          bomb.rotation.z = -Math.atan2(7.68 * u, 4.515);
        }
        const age = t - fighterImpactTime;
        fire.visible = age >= 0 && age < 0.66;
        smoke.visible = age > 0.13 && age < 1.51;
        ring.visible = age >= 0 && age < 0.58;
        if (fire.visible) {
          const burst = (0.08 + 1.18 * ease(0, 0.14, age)) * (1 - ease(0.19, 0.66, age));
          fire.position.set(x, 0.4 + age * 0.78, z);
          fire.rotation.y = side * 2.1;
          fire.scale.set(burst, burst * (1 + age * 0.7), burst);
        }
        if (smoke.visible) {
          const rise = age - 0.13, puff = ease(0, 0.24, rise) * (1 - ease(0.53, 1.38, rise));
          smoke.position.set(x + 0.35 * rise, 0.64 + 1.16 * rise, z + 0.18 * rise);
          smoke.rotation.y = side * 2.1 + rise * 0.25;
          smoke.scale.setScalar(puff * (1 + rise * 0.52));
        }
        if (ring.visible) {
          const radius = 0.24 + 1.78 * (1 - (1 - age / 0.58) ** 2);
          ring.position.set(x, 0.023, z);
          ring.scale.set(radius, 1.65 * (1 - ease(0.19, 0.58, age)), radius);
          ring.position.y -= 0.14 * ease(0.25, 0.58, age);
        }
      }
    }
  };

  // src/lte/eventClass/godzilla-evacuation/EncounterArt.ts
  var EncounterArt = class {
    building = new Group();
    rubbleSettled = false;
    chunks;
    strike;
    constructor(scene) {
      scene.root.add(this.building);
      const paint = scene.paint(0.82);
      const part = (geometry) => scene.clay(geometry, paint);
      this.strike = new FighterStrike(part);
      this.chunks = [0, 1].flatMap(
        (floor) => [-1, 1].map((side) => {
          const blocks = [block(0, 0, 0, 0.8, 0.58, 1.28, floor ? 10599110 : 14207674)];
          for (const x of [-0.23, 0.23]) {
            blocks.push(
              block(x, 0.04, 0.65, 0.22, 0.28, 0.036, 4612982),
              block(x, 0.04, -0.65, 0.22, 0.28, 0.036, 4612982)
            );
          }
          blocks.push(block(side * 0.41, 0.04, 0, 0.035, 0.29, 0.46, 4612982));
          if (floor) blocks.push(block(0, 0.34, 0, 0.92, 0.13, 1.43, 14674920));
          const node = part(combine(blocks));
          this.building.add(node);
          return { node, side, floor };
        })
      );
    }
    house(point, age) {
      this.building.position.copy(point);
      if (age >= 1.6 && this.rubbleSettled) return;
      this.rubbleSettled = age >= 1.6;
      for (const { node, side, floor } of this.chunks) {
        const lag = (side + 1) * 0.075 + floor * 0.16;
        const local = age - lag;
        const buckle = ease(0, 0.13, local) * (1 - ease(0.13, 0.39, local));
        const fall = Math.min(1, Math.max(0, (local - 0.1) / (0.61 + floor * 0.19)));
        const slide = 1 - (1 - fall) ** 2;
        const landed = local - (0.71 + floor * 0.19);
        const settle = Math.sin(Math.PI * ease(0, 0.2, landed)) * 0.065;
        const rest = 0.17 + floor * 0.09;
        const start = 0.29 + 0.58 * floor;
        node.position.set(
          side * (0.4 + (0.47 + 0.46 * floor) * slide) - 0.12 * buckle,
          start + (rest - start) * fall * fall + floor * 0.16 * Math.sin(Math.PI * fall) + settle,
          (floor - 0.4) * (side + 0.45) * 0.55 * slide
        );
        node.rotation.set(
          (floor - 0.37) * 0.68 * fall,
          side * 0.39 * slide,
          side * ((0.43 + floor * 0.7) * fall - 0.09 * buckle - settle)
        );
        const crush = ease(0.1, 0.86, local);
        node.scale.set(1 - 0.21 * crush, 1 - (0.67 - 0.12 * floor) * crush - 0.09 * buckle, 1 - 0.2 * crush);
      }
    }
  };

  // src/lte/eventClass/godzilla-evacuation/StrikeOffer.ts
  var silhouette = [
    0,
    -10,
    2,
    -6,
    2,
    -2,
    9,
    4,
    9,
    6,
    2,
    3,
    2,
    6,
    5,
    9,
    1,
    8,
    0,
    10,
    -1,
    8,
    -5,
    9,
    -2,
    6,
    -2,
    3,
    -9,
    6,
    -9,
    4,
    -2,
    -2,
    -2,
    -6
  ];
  var icon = [];
  for (const [x, y, scale] of [
    [24, 15, 1.1],
    [11, 30, 0.85],
    [37, 30, 0.85]
  ]) {
    for (const [size, color] of [
      [1.13, 2505555],
      [0.87, 9091539]
    ]) {
      icon.push({ color, points: silhouette.map((v, i) => (i % 2 ? y : x) + v * scale * size) });
    }
    icon.push({
      color: 16043388,
      points: [x, y - 6 * scale, x + 1.6 * scale, y, x, y + 2 * scale, x - 1.6 * scale, y]
    });
  }
  var strikeOffer = {
    title: "Call in a strike",
    description: "Drive the monster out of the city.",
    gemPrice: "19",
    hourlyIncome: true,
    icon
  };

  // src/lte/eventClass/godzilla-evacuation/MonsterPatches.ts
  function tone(fromHz, toHz, decayMs, gain, delayMs = 0, attackMs = 8, holdMs = 0) {
    return { waveform: "sine", fromHz, toHz, decayMs, gain, delayMs, attackMs, holdMs };
  }
  function grit(from, to, ms, gain, delay = 0, attack = 12, hold = 0) {
    return { ...tone(from, to, ms, gain, delay, attack, hold), noise: true };
  }
  function triangle(from, to, ms, gain, delay = 0, attack = 8, hold = 0) {
    return { ...tone(from, to, ms, gain, delay, attack, hold), waveform: "triangle" };
  }
  var bugle = [
    [293.66, 0, 48, 0.017],
    [440, 148, 54, 0.015],
    [587.33, 296, 100, 0.022],
    [698.46, 513, 96, 0.021],
    [587.33, 708, 35, 0.013],
    [440, 838, 58, 0.015],
    [587.33, 1020, 290, 0.024, 280]
  ];
  var monsterPatches = {
    // Heel, pavement contact, then weight settling. The knock reads above the score's bass.
    step: [
      tone(83, 40, 330, 0.019, 11, 19),
      triangle(217, 91, 123, 0.01, 0, 5),
      grit(980, 280, 150, 8e-3, 4, 6),
      grit(430, 165, 190, 4e-3, 66, 18)
    ],
    // One jaw opening and closing. Keep both pitched registers on the same envelope and trajectory.
    roar: [
      { ...tone(78, 59, 560, 0.035, 0, 94, 468), fuzz: true, sweep: "growl", linearRelease: true },
      { ...tone(156, 118, 560, 0.033, 0, 94, 468), voicing: "throat", sweep: "growl", linearRelease: true },
      grit(560, 950, 470, 0.012, 48, 130, 135),
      grit(1320, 480, 540, 9e-3, 294, 118, 95),
      triangle(103, 51, 280, 6e-3, 818, 65)
    ],
    beam: [
      { ...grit(2570, 1060, 240, 0.015, 0, 26), sweep: "beam-high" },
      { ...grit(940, 420, 240, 0.016, 0, 62), sweep: "beam-low" },
      tone(89, 73.4, 240, 0.013, 0, 27),
      triangle(169, 146.8, 240, 9e-3, 0, 36),
      // A close pair beats against itself while the independently swept air moves around it.
      { ...triangle(240, 219, 240, 0.014, 0, 40), fuzz: true, sweep: "buzz" },
      { ...triangle(244, 222, 240, 9e-3, 0, 56), fuzz: true, sweep: "buzz" }
    ],
    impact: [
      grit(2150, 690, 125, 0.022, 0, 5),
      tone(110, 41, 390, 0.028, 7, 13),
      triangle(281, 94, 180, 0.012, 18, 9),
      grit(950, 370, 275, 0.013, 65, 15),
      grit(530, 180, 430, 9e-3, 157, 35)
    ],
    // Crossfade the arriving turbine with the lower exhaust pitch at the nearest pass (~1.46 s).
    jets: [
      { ...grit(460, 2150, 240, 0.018, 0, 1240, 58), linearRelease: true },
      { ...triangle(169, 355, 210, 8e-3, 0, 1210, 80), linearRelease: true },
      grit(1830, 390, 950, 0.019, 1260, 170, 70),
      triangle(252, 102, 940, 9e-3, 1300, 155, 35)
    ],
    fanfare: [
      ...bugle.map(([hz, delay, held, gain, release = 110]) => ({
        ...tone(hz * 0.991, hz, release, gain, delay, 19, held),
        voicing: "brass"
      })),
      triangle(293.66, 293.66, 310, 9e-3, 1031, 48, 240)
    ],
    bomb: [
      grit(3150, 800, 100, 0.026, 0, 3),
      { ...tone(111, 39, 405, 0.033, 5, 10), fuzz: true },
      triangle(192, 68, 240, 0.015, 12, 11),
      grit(1160, 280, 490, 0.022, 24, 18, 38),
      grit(590, 145, 720, 0.012, 107, 36)
    ],
    retreat: [
      { ...tone(347, 151, 1140, 0.018, 0, 85, 1740), sweep: "whine", linearRelease: true },
      { ...tone(694, 302, 1140, 5e-3, 0, 85, 1740), voicing: "throat", sweep: "whine", linearRelease: true }
    ]
  };
  function monsterCharge(hz) {
    const intensity = Math.min(1, Math.max(0, (hz - 170) / 600));
    return [
      tone(hz * 0.88, hz * 1.03, 265, 4e-3 + 4e-3 * intensity, 0, 48, 26),
      triangle(hz * 1.77, hz * 2.06, 175, 15e-4 + 2e-3 * intensity, 9, 67, 16),
      grit(hz + 460, hz + 990, 210, 25e-4, 0, 74)
    ];
  }
  function monsterBeam(releaseMs, endMs) {
    return monsterPatches.beam.map((layer) => {
      const attackMs = Math.max(1, Math.min(layer.attackMs ?? 12, releaseMs || endMs));
      const holdMs = Math.max(0, releaseMs - attackMs);
      return { ...layer, attackMs, holdMs, decayMs: Math.max(1, endMs - attackMs - holdMs), linearRelease: true };
    });
  }
  var monsterCuePreviews = { ...monsterPatches, charge: monsterCharge(650), beam: monsterBeam(1860, 2100) };

  // src/lte/eventClass/godzilla-evacuation/MonsterAudio.ts
  var MonsterAudio = class {
    constructor(ctx) {
      this.ctx = ctx;
    }
    ctx;
    nextRoar = 8;
    previous;
    screen = new Vector3();
    panAt(point, spread = 0) {
      this.screen.copy(point).project(this.ctx.scene.camera);
      return Math.max(-0.75, Math.min(0.75, this.screen.x * 0.65 + spread));
    }
    flee(count, building) {
      if (count > 0) this.ctx.audio.cheer(this.panAt(building, (Math.random() - 0.5) * 0.24));
    }
    update(dt, breath, phase, time, walk, walkLength, position, target) {
      const before = this.previous;
      this.previous = { breath, phase, time, walk };
      if (!before || dt <= 0 || dt > 0.25) return;
      const pan = this.panAt(position);
      const play = (patch, atPan = pan, vary = true, cue = Object.keys(monsterPatches).find((key) => monsterPatches[key] === patch)) => {
        const pitch = vary ? 2 ** ((Math.random() - 0.5) * 0.6 / 12) : 1;
        this.ctx.audio.play(patch.map((t) => ({ ...t, fromHz: t.fromHz * pitch, toHz: t.toHz * pitch })), atPan, cue);
      };
      if (breath >= 0) {
        const crossed = (marker) => before.breath < marker && breath >= marker;
        if (phase === 0 && crossed(0.04)) play(monsterPatches.roar);
        if (phase === 1 && crossed(0.04) && time >= this.nextRoar) {
          play(monsterPatches.roar);
          this.nextRoar = time + 12 + Math.random() * 9;
        }
        for (const marker of [0.3, 0.65, 1, 1.35, 1.65, 1.85, 2.1, 2.35, 2.55]) {
          if (!crossed(marker)) continue;
          const hz = 170 + marker * 235;
          play(monsterCharge(hz), pan, false, "charge");
        }
        if (crossed(fireStart) && breath < beamFadeEnd) {
          const remaining = (marker) => Math.max(0, marker - breath - (phase === 0 ? Math.max(0, impactTime - breath) * 0.5 : 0));
          const releaseMs = remaining(beamRelease) * 1e3;
          const endMs = remaining(beamFadeEnd) * 1e3;
          play(monsterBeam(releaseMs, endMs), pan, false, "beam");
        }
        if (crossed(impactTime)) play(monsterPatches.impact, this.panAt(target));
      }
      if (phase === 1 && before.phase !== 1) this.nextRoar = 3 + Math.random() * 7;
      if (phase === 2) {
        const previousTime = before.phase === phase ? before.time : -1;
        if (previousTime < 0) play(monsterPatches.fanfare, 0, false);
        for (const { side, lag } of fighterFormation) {
          if (previousTime < lag && time >= lag) play(monsterPatches.jets, -0.28 + side * 0.23);
          const hit = fighterImpactTime + lag;
          if (previousTime < hit && time >= hit)
            play(monsterPatches.bomb, Math.max(-0.75, Math.min(0.75, pan + side * 0.24)));
        }
        if (previousTime < 2.45 && time >= 2.45) play(monsterPatches.retreat);
      }
      if (breath < 0.15 && before.phase === phase) {
        const a = before.walk / walkLength, b = walk / walkLength;
        for (const plant of [0, 0.5]) {
          const crossed = b >= a ? a < plant && b >= plant : a < plant || b >= plant;
          if (crossed) play(monsterPatches.step);
        }
      }
    }
  };

  // src/lte/eventClass/godzilla-evacuation/Encounter.ts
  var approach = 0;
  var patrol = 1;
  var strike = 2;
  var travelSeconds = 210;
  var windup = 1.65;
  var retreatStart = 2.02;
  var retreatEnd = 5.5;
  var chargeStart = 1.82;
  var chargeEnd = 2.6;
  var extraCharge = 0.9;
  function openingBreath(seconds) {
    const t = seconds - windup;
    if (t < 0) return -1;
    const stretch = Math.max(0, Math.min(1, (t - chargeStart) / (chargeEnd - chargeStart + extraCharge)));
    return t - stretch * extraCharge;
  }
  var openingSpeed = 2;
  var hitTime = (windup + impactTime + extraCharge) / openingSpeed;
  var cameraReturnStart = hitTime + (beamFadeEnd - impactTime) + 0.18;
  var cameraReturnSeconds = 1.2;
  var Encounter = class {
    constructor(ctx, hitTest) {
      this.ctx = ctx;
      this.offer = { ...strikeOffer, hitTest };
      this.audio = new MonsterAudio(ctx);
      this.art = ctx.scene.buildParts(() => new EncounterArt(ctx.scene));
      this.state = ctx.gameplay.state;
      this.layout();
    }
    ctx;
    art;
    state;
    origin = new Vector3();
    corner = new Vector3();
    middle = new Vector3();
    house = new Vector3();
    point = new Vector3();
    target = new Vector3();
    impactStart = new Vector3();
    last = new Vector3();
    focus = new Vector3();
    bendIn = new Vector3();
    bendOut = new Vector3();
    tangent = new Vector3();
    shotSpan = 0;
    radius = -1;
    shot = false;
    audio;
    reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    offer;
    layout() {
      const { gate } = this.ctx.scene, axis = this.ctx.scene.approachAxis;
      if (this.radius === gate.radius) return;
      this.radius = gate.radius;
      const place = (out, depth, side) => out.set(
        gate.offsetX + axis.x * (depth + gate.radius) + axis.z * side,
        0,
        gate.offsetZ + axis.z * (depth + gate.radius) - axis.x * side
      );
      place(this.origin, 29, -13);
      place(this.corner, 7.8, -13);
      place(this.middle, 7.8, 0);
      this.bendIn.copy(this.corner).addScaledVector(this.tangent.subVectors(this.origin, this.corner).normalize(), 3);
      this.bendOut.copy(this.corner).addScaledVector(this.tangent.subVectors(this.middle, this.corner).normalize(), 3);
      this.house.copy(this.origin);
      this.house.x += 4.1;
      this.house.z += 1.3;
    }
    start() {
      Object.assign(this.state, { phase: approach, time: 0, intro: 1, released: 0 });
      this.restore();
    }
    restore() {
      this.layout();
      if (this.state.phase === patrol) {
        this.ctx.gameplay.offer(this.offer);
      }
      if (this.state.phase === approach && this.state.intro && this.state.time < cameraReturnStart + cameraReturnSeconds)
        this.openingShot(this.state.time);
      this.art.house(this.house, this.state.phase === approach && this.state.intro ? this.state.time - hitTime : 2);
    }
    frame(p, mix) {
      if (!mix && !this.shot) return;
      if (!this.shot) {
        const camera = this.ctx.scene.camera;
        const height = camera.top - camera.bottom, width = camera.right - camera.left;
        this.shotSpan = Math.max(height / camera.zoom, 17, 16 * height / width);
      }
      this.ctx.scene.frame(p.x, p.z, mix, this.shotSpan);
      this.shot = mix > 0;
    }
    openingShot(seconds) {
      const blend = this.reducedMotion ? Number(seconds < cameraReturnStart) : 1 - ease(cameraReturnStart, cameraReturnStart + cameraReturnSeconds, seconds);
      this.focus.copy(this.house).lerp(this.origin, 0.5);
      this.frame(this.focus, blend);
    }
    route(u, out) {
      const first = this.origin.distanceTo(this.bendIn), last = this.bendOut.distanceTo(this.middle);
      const d = Math.max(0, Math.min(1, u)) * (first + 6 + last);
      if (d <= first) return out.lerpVectors(this.origin, this.bendIn, d / first);
      if (d >= first + 6) return out.lerpVectors(this.bendOut, this.middle, (d - first - 6) / last);
      const t = (d - first) / 6;
      return out.copy(this.bendIn).multiplyScalar((1 - t) ** 2).addScaledVector(this.corner, 2 * t * (1 - t)).addScaledVector(this.bendOut, t * t);
    }
    retreat(u, out) {
      return this.route(1 - u, out).addScaledVector(this.tangent.subVectors(this.last, this.middle), 1 - ease(0, 0.28, u));
    }
    enterPatrol() {
      Object.assign(this.state, { phase: patrol, time: 0, sinceHit: 0, serious: 0, next: 4, breath: -1 });
      this.ctx.gameplay.offer(this.offer);
    }
    roam(t, out) {
      const axis = this.ctx.scene.approachAxis;
      const side = Math.sin(t * 0.15) * 0.95, depth = Math.sin(t * 0.21) * 0.65 * ease(0, 2, t);
      return out.set(
        this.middle.x + axis.z * side + axis.x * depth,
        0,
        this.middle.z - axis.x * side + axis.z * depth
      );
    }
    aim(at, actor, dt) {
      const from = actor.root.position;
      if (Math.hypot(at.x - from.x, at.z - from.z) < 1e-3) return;
      const yaw = Math.atan2(at.x - from.x, at.z - from.z) - Math.atan2(actor.groundHit.x, actor.groundHit.z);
      const previous = this.state.yaw ?? yaw;
      const difference = yaw - previous;
      const delta = Math.atan2(Math.sin(difference), Math.cos(difference));
      const step = delta * -Math.expm1(-dt * 4);
      this.state.yaw = actor.root.rotation.y = previous + Math.max(-1.85 * dt, Math.min(1.85 * dt, step));
    }
    attack(dt, actor) {
      const s = this.state;
      s.sinceHit += dt;
      if (!s.serious && s.sinceHit >= 30) {
        s.serious = 1;
        s.next = s.breath >= 0 && !s.impacted ? s.time - s.breath + 10 : s.time;
      }
      if (s.breath < 0 && s.time >= s.next) {
        if (!this.ctx.gameplay.targetWalker(this.target, false, true)) {
          s.next = s.time + 0.5;
          return -1;
        }
        s.tx = this.target.x;
        s.tz = this.target.z;
        s.breath = s.impacted = 0;
        s.next = s.time + (s.serious ? 10 : 8 + Math.random() * 8);
      }
      if (s.breath < 0) return -1;
      this.target.set(s.tx, 0.025, s.tz);
      const previous = s.breath;
      s.breath += dt;
      const impact = !s.impacted && s.breath >= impactTime;
      if (!s.impacted && (impact || Math.floor(previous * 5) !== Math.floor(s.breath * 5))) {
        if (!this.ctx.gameplay.targetWalker(this.target, true, true)) {
          s.breath = -1;
          s.next = s.time + 0.5;
          return -1;
        }
        s.tx = this.target.x;
        s.tz = this.target.z;
      }
      if (impact) {
        this.impactStart.copy(this.point).lerp(this.target, 0.55);
        s.impactX = this.impactStart.x;
        s.impactZ = this.impactStart.z;
        s.impacted = 1;
        s.victims = 0;
      }
      const age = s.breath - impactTime;
      if (s.impacted && s.victims < 100 && (impact || age < damageSeconds && Math.floor(age * 10) !== Math.floor((previous - impactTime) * 10))) {
        const hits = this.ctx.gameplay.hitWalkers(s.impactX, s.impactZ, s.tx, s.tz, breathDamageRadius, 100 - s.victims, true);
        s.victims += hits;
        if (hits) s.sinceHit = 0;
      }
      this.aim(this.target, actor, dt);
      const breath = s.breath;
      if (breath >= actor.breathLength) s.breath = -1;
      return breath;
    }
    update(dt, actor) {
      const s = this.state;
      this.layout();
      if (s.yaw !== void 0) actor.root.rotation.y = s.yaw;
      if (s.phase === patrol && this.ctx.gameplay.takeAction()) {
        this.roam(s.time, this.point);
        Object.assign(s, { phase: strike, time: 0, fromX: this.point.x, fromZ: this.point.z, breath: -1, intro: 0 });
        this.ctx.gameplay.offer();
      }
      s.time += dt;
      let breath = -1, snoutLift = 0;
      const beforeImpact = s.phase === approach && s.intro ? Math.max(0, Math.min(dt, hitTime - (s.time - dt))) : 0;
      const run = s.phase === strike ? ease(retreatStart, retreatStart + 0.6, s.time) * (1 - ease(retreatEnd - 0.6, retreatEnd, s.time)) : 0;
      s.walk = ((s.walk ?? 0) + dt * (1 + 3 * run) + beforeImpact * (openingSpeed - 1)) % actor.walkLength;
      if (s.phase === approach) {
        this.route(s.time / travelSeconds, this.point);
        const clipTime = s.time + Math.min(s.time, hitTime) * (openingSpeed - 1);
        if (s.intro) {
          const age = s.time - hitTime;
          const stride = 2.1 * (1 - ease(-0.5, windup + 0.15, clipTime));
          const brace = 0.15 * ease(-0.8, -0.22, age) * (1 - ease(-0.22, 0, age));
          const recoil = 0.32 * ease(-0.02, 0.15, age) * (1 - ease(0.15, 0.68, age));
          this.point.addScaledVector(this.last.subVectors(this.origin, this.house).normalize(), stride + brace + recoil);
          this.point.y -= 0.52 * (brace + recoil);
        }
        actor.root.position.copy(this.point);
        if (s.intro && clipTime < windup + extraCharge + actor.breathLength) {
          this.target.copy(this.house);
          this.aim(this.target, actor, dt);
          breath = openingBreath(clipTime);
          snoutLift = 1.15 * ease(0.5, 1.86, breath) * (1 - ease(2.22, impactTime, breath));
        } else {
          this.aim(this.route((s.time + 0.2) / travelSeconds, this.target), actor, dt);
        }
        if (s.intro && s.released < 7) {
          const age = s.time - hitTime;
          const due = age < 0.18 ? 0 : age < 0.39 ? 2 : age < 0.68 ? 4 : 7;
          if (due > s.released) {
            const axis = this.ctx.scene.approachAxis;
            const released = this.ctx.gameplay.spawnWalkers(
              0,
              due - s.released,
              "1",
              this.house.x - 0.88 * axis.x,
              this.house.z - 0.88 * axis.z
            );
            s.released += released;
            if (dt > 0 && dt <= 0.25) this.audio.flee(released, this.house);
          }
        }
        if (s.intro) {
          this.art.house(this.house, s.time - hitTime);
          this.openingShot(s.time);
        }
        if (s.time >= travelSeconds) this.enterPatrol();
      } else if (s.phase === patrol) {
        this.roam(s.time, this.point);
        actor.root.position.copy(this.point);
        breath = this.attack(dt, actor);
        if (breath < 0) this.aim(this.roam(s.time + 0.15, this.target), actor, dt);
      } else {
        this.last.set(s.fromX, 0, s.fromZ);
        const progress = ease(retreatStart, retreatEnd, s.time);
        this.retreat(progress, this.point);
        actor.root.position.copy(this.point);
        this.aim(this.retreat(Math.min(1, progress + 0.012), this.target), actor, dt);
        this.art.strike.fly(s.time, this.last);
        this.frame(
          this.focus.copy(this.last).lerp(this.point, 0.66),
          ease(0, 0.48, s.time) * (1 - ease(3.6, retreatEnd, s.time))
        );
        if (s.time >= retreatEnd) {
          this.ctx.gameplay.finishAction(this.point.x, this.point.z);
          Object.assign(s, { phase: approach, time: 0, intro: 0 });
        }
      }
      const footprint = s.phase === patrol && breath >= impactTime && s.impacted && s.impactX !== void 0 ? this.impactStart.set(s.impactX, this.target.y, s.impactZ) : void 0;
      actor.sample(this.ctx.scene.camera, s.walk, breath, 1, 0, breath >= 0 ? this.target : void 0, snoutLift, footprint);
      this.audio.update(dt, breath, s.phase, s.time, s.walk, actor.walkLength, actor.root.position, this.target);
    }
  };

  // src/lte/eventClass/godzilla-evacuation/index.ts
  function createEvent(context) {
    const playback = loadMonster(context);
    let actor;
    const encounter = new Encounter(context, (raycaster) => actor?.hitTest(raycaster) ?? false);
    let error;
    let disposed = false;
    const ready = playback.ready.then(
      (ready2) => {
        if (disposed) return;
        actor = ready2;
        encounter.update(0, actor);
      },
      (cause) => {
        error = cause;
      }
    );
    return {
      ready,
      audioPreviews: monsterCuePreviews,
      onStart: () => encounter.start(),
      onResume: () => encounter.restore(),
      update(dt) {
        if (error) throw error;
        if (actor) encounter.update(dt, actor);
      },
      dispose() {
        disposed = true;
        playback.dispose();
      }
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior.createEvent;
}