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
  var release = 4.49;
  var beamFadeEnd = release + 0.24;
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
      const vertices = 3 * (crestRows + 5 * 49 + 19 + 2 * 29 + 20 * 2);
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
      const intensity = ease(fireStart, fireStart + 0.08, t) * (1 - ease(release, beamFadeEnd, t));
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
    sample(camera, walkTime, attack, walkWeight = 1, mouth = 0, target, snoutLift = 0) {
      this.root.updateWorldMatrix(true, false);
      camera.updateWorldMatrix(true, false);
      this.frustum.setFromProjectionMatrix(
        temporary.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        camera.coordinateSystem,
        camera.reversedDepth
      );
      this.worldBounds.copy(attack < 0 ? this.bodyBounds : this.breathBounds).applyMatrix4(this.root.matrixWorld);
      if (target && attack >= 0) this.worldBounds.expandByPoint(target);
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
      this.fx.finish();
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

  // src/lte/eventClass/godzilla-evacuation/EncounterArt.ts
  function block(x, y, z, w, h, d, color) {
    return { geometry: new BoxGeometry(w, h, d).translate(x, y, z), color };
  }
  function hull(vertices, indices, color) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    return { geometry: geometry.toNonIndexed(), color };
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
  function fighter() {
    const solids = [
      hull(
        [1.28, 0, 0, -0.82, 0.18, 0, -0.85, 0, 0.19, -0.85, -0.13, 0, -0.85, 0, -0.19],
        [0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 1, 4, 1, 2, 3, 1, 3, 4],
        10205387
      )
    ];
    for (const side of [-1, 1]) {
      const faces = side === 1 ? [0, 1, 2, 2, 1, 0] : [0, 2, 1, 1, 2, 0];
      solids.push(
        hull([0.48, 0, side * 0.08, -0.72, 0.015, side * 1.08, -0.55, 0, side * 0.12], faces, 5270922),
        hull([-0.36, 0.07, side * 0.13, -0.85, 0.52, side * 0.3, -0.85, 0.08, side * 0.15], faces, 4682899),
        block(-0.7, 0.09, side * 0.18, 0.25, 0.09, 0.14, 14977602)
      );
    }
    solids.push({
      geometry: new SphereGeometry(1, 8, 5).scale(0.36, 0.15, 0.15).translate(0.26, 0.09, 0),
      color: 3165026
    });
    return combine(solids);
  }
  var EncounterArt = class {
    building = new Group();
    rubbleSettled = false;
    chunks;
    jets;
    bombs;
    flashes;
    constructor(scene) {
      scene.root.add(this.building);
      const paint = scene.paint(0.82);
      const part = (geometry) => scene.clay(geometry, paint);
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
      this.jets = Array.from({ length: 3 }, () => part(fighter()));
      this.bombs = this.jets.map(
        () => part(combine([{ geometry: new SphereGeometry(1, 8, 5).scale(0.16, 0.31, 0.16), color: 4410716 }]))
      );
      this.flashes = this.jets.map(
        () => part(combine([{ geometry: new SphereGeometry(1, 8, 6), color: 16758085 }]))
      );
      this.fly(-1, new Vector3());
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
    fly(t, point) {
      for (let i = 0; i < 3; i++) {
        const jet = this.jets[i], bomb = this.bombs[i], flash = this.flashes[i];
        const side = [0, -1, 1][i], lag = Math.abs(side) * 0.21, pass = t - lag;
        jet.visible = t >= 0 && pass < 3;
        bomb.visible = pass >= 0.97 && pass < 1.62;
        flash.visible = pass >= 1.62 && pass < 2.24;
        if (jet.visible) {
          jet.position.set(point.x + (pass - 1.4) * 10, 4.3 + Math.max(0, pass - 1.7) * 2, point.z + side * 1.85);
          jet.rotation.z = Math.max(0, pass - 1.55) * 0.23;
        }
        if (bomb.visible) {
          const u = (pass - 0.97) / 0.65;
          bomb.position.set(point.x - 4.3 * (1 - u), 0.45 + 3.8 * (1 - u * u), point.z + side * (1.85 - 1.4 * u));
          bomb.rotation.z = 1 - u;
        }
        if (flash.visible) {
          const u = (pass - 1.62) / 0.62;
          flash.position.set(point.x + side * 0.35, 0.6 + u * 0.85, point.z + side * 0.45);
          flash.scale.setScalar(0.01 + 1.25 * Math.sin(Math.PI * u));
        }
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
    title: "Call in strike",
    description: "Send three fighters to drive the monster back.",
    gemPrice: "10",
    icon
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
  var cameraReturnSeconds = 0.5;
  var openingYaw = 0.82;
  var Encounter = class {
    constructor(ctx) {
      this.ctx = ctx;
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
    last = new Vector3();
    focus = new Vector3();
    walk = 0;
    radius = -1;
    shot = false;
    facingSet = false;
    reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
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
        this.ctx.gameplay.offer(strikeOffer);
      }
      if (this.state.phase === approach && this.state.intro && this.state.time < cameraReturnStart + cameraReturnSeconds)
        this.openingShot(this.state.time);
      this.art.house(this.house, this.state.phase === approach && this.state.intro ? this.state.time - hitTime : 2);
    }
    frame(p, mix, yaw) {
      if (!mix && !this.shot) return;
      this.ctx.scene.frame(p.x, p.z, mix, void 0, void 0, yaw);
      this.shot = mix > 0;
    }
    openingShot(seconds) {
      const blend = this.reducedMotion ? Number(seconds < cameraReturnStart) : 1 - ease(cameraReturnStart, cameraReturnStart + cameraReturnSeconds, seconds);
      this.focus.copy(this.house).lerp(this.origin, 0.5);
      this.frame(this.focus, blend, openingYaw);
    }
    route(u) {
      const a = this.origin.distanceTo(this.corner), b = this.corner.distanceTo(this.middle);
      const d = Math.max(0, Math.min(1, u)) * (a + b);
      return d < a ? this.point.lerpVectors(this.origin, this.corner, d / a) : this.point.lerpVectors(this.corner, this.middle, (d - a) / b);
    }
    enterPatrol() {
      Object.assign(this.state, { phase: patrol, time: 0, sinceHit: 0, serious: 0, next: 4, breath: -1 });
      this.ctx.gameplay.offer(strikeOffer);
    }
    roam(t) {
      const axis = this.ctx.scene.approachAxis;
      const side = Math.sin(t * 0.15) * 0.95, depth = Math.sin(t * 0.21) * 0.65;
      return this.point.set(
        this.middle.x + axis.z * side + axis.x * depth,
        0,
        this.middle.z - axis.x * side + axis.z * depth
      );
    }
    aim(at, actor, dt) {
      const from = actor.root.position;
      if (Math.hypot(at.x - from.x, at.z - from.z) < 1e-3) return;
      const yaw = Math.atan2(at.x - from.x, at.z - from.z) - Math.atan2(actor.groundHit.x, actor.groundHit.z);
      const delta = yaw - actor.root.rotation.y;
      actor.root.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (this.facingSet ? -Math.expm1(-dt * 5) : 1);
      this.facingSet = true;
    }
    chooseTarget() {
      const s = this.state, host2 = this.ctx.gameplay;
      if (!(s.serious || Math.random() < 0.25) || !host2.targetWalker(this.target)) {
        const angle = Math.random() * 2 * Math.PI, reach = 2 + Math.random() * 7;
        this.target.set(this.point.x + reach * Math.cos(angle), 0.025, this.point.z + reach * Math.sin(angle));
      }
      s.tx = this.target.x;
      s.tz = this.target.z;
    }
    attack(dt, actor) {
      const s = this.state;
      s.sinceHit += dt;
      if (!s.serious && s.sinceHit >= 30) {
        s.serious = 1;
        s.next = s.breath >= 0 && !s.impacted ? s.time - s.breath + 10 : s.time;
      }
      if (s.breath < 0 && s.time >= s.next) {
        s.breath = 0;
        s.impacted = 0;
        this.chooseTarget();
        s.next = s.time + (s.serious ? 10 : 8 + Math.random() * 8);
      }
      if (s.breath < 0) return -1;
      this.target.set(s.tx, 0.025, s.tz);
      s.breath += dt;
      if (!s.impacted && s.breath >= impactTime) {
        if (s.serious) this.ctx.gameplay.targetWalker(this.target, true);
        s.tx = this.target.x;
        s.tz = this.target.z;
        this.last.copy(this.point).lerp(this.target, 0.55);
        const hits = this.ctx.gameplay.hitWalkers(this.last.x, this.last.z, this.target.x, this.target.z, 1.4, 100);
        if (hits) s.sinceHit = 0;
        s.impacted = 1;
      }
      this.aim(this.target, actor, dt);
      const breath = s.breath;
      if (breath >= actor.breathLength) s.breath = -1;
      return breath;
    }
    update(dt, actor) {
      const s = this.state;
      this.layout();
      if (s.phase === patrol && this.ctx.gameplay.takeAction()) {
        this.roam(s.time);
        Object.assign(s, { phase: strike, time: 0, fromX: this.point.x, fromZ: this.point.z, breath: -1, intro: 0 });
        this.ctx.gameplay.offer();
      }
      s.time += dt;
      let breath = -1, snoutLift = 0;
      const beforeImpact = s.phase === approach && s.intro ? Math.max(0, Math.min(dt, hitTime - (s.time - dt))) : 0;
      this.walk = (this.walk + dt * (s.phase === strike ? 4 : 1) + beforeImpact * (openingSpeed - 1)) % actor.walkLength;
      if (s.phase === approach) {
        this.route(s.time / travelSeconds);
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
          this.last.copy(this.point);
          this.aim(this.route((s.time + 0.2) / travelSeconds), actor, dt);
          this.point.copy(this.last);
        }
        if (s.intro && s.released < 7) {
          const age = s.time - hitTime;
          const due = age < 0.18 ? 0 : age < 0.39 ? 2 : age < 0.68 ? 4 : 7;
          if (due > s.released) {
            const axis = this.ctx.scene.approachAxis;
            s.released += this.ctx.gameplay.spawnWalkers(
              0,
              due - s.released,
              "1",
              this.house.x - 0.88 * axis.x,
              this.house.z - 0.88 * axis.z
            );
          }
        }
        if (s.intro) {
          this.art.house(this.house, s.time - hitTime);
          this.openingShot(s.time);
        }
        if (s.time >= travelSeconds) this.enterPatrol();
      } else if (s.phase === patrol) {
        this.roam(s.time);
        actor.root.position.copy(this.point);
        if (s.breath < 0) this.aim(this.roam(s.time + 0.15), actor, dt);
        this.point.copy(actor.root.position);
        breath = this.attack(dt, actor);
      } else {
        this.last.set(s.fromX, 0, s.fromZ);
        this.route(1 - ease(retreatStart, retreatEnd, s.time));
        const entrance = ease(retreatStart, retreatStart + 0.5, s.time);
        this.point.lerpVectors(this.last, this.point, entrance);
        actor.root.position.copy(this.point);
        this.aim(s.time < retreatStart ? this.house : s.time < 3.7 ? this.corner : this.origin, actor, dt);
        this.art.fly(s.time, this.last);
        this.frame(
          this.focus.copy(this.last).lerp(this.point, 0.66),
          ease(0, 0.48, s.time) * (1 - ease(3.6, retreatEnd, s.time))
        );
        if (s.time >= retreatEnd) Object.assign(s, { phase: approach, time: 0, intro: 0 });
      }
      actor.sample(this.ctx.scene.camera, this.walk, breath, 1, 0, breath >= 0 ? this.target : void 0, snoutLift);
    }
  };

  // src/lte/eventClass/godzilla-evacuation/index.ts
  function createEvent(context) {
    const playback = loadMonster(context);
    const encounter = new Encounter(context);
    let actor;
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