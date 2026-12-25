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

  // src/lte/eventClass/dinosaur-breakout/DinosaurStampede.ts
  var stampedeTiming = { duration: 10, windup: 0.65, step: 0.27 };
  var speed = 1.07 / stampedeTiming.step;
  var turnSpeed = 3.25;
  var crowdThreshold = 80;
  var chargeSteps = 5;
  var epsilon = 1e-9;
  var leftFoot = { side: 0.475, plant: 0.665, firstThird: 0.315, secondThird: -0.045, lift: -0.405, swing: 0.435 };
  var rightFoot = { side: -0.485, plant: 0.66, firstThird: 0.305, secondThird: -0.055, lift: -0.405, swing: 0.425 };
  var crossings = [[4.2, -3.6], [10.3, 3.8], [15.5, -0.8], [4.4, 4]];
  function dispatching(station2) {
    return (station2.state === "automated" || station2.state === "running") && station2.unpaidWalkers > 0;
  }
  var DinosaurStampede = class {
    constructor(ctx, onStep, streets) {
      this.ctx = ctx;
      this.onStep = onStep;
      this.streets = streets;
      this.state = ctx.gameplay.state;
    }
    ctx;
    onStep;
    streets;
    state;
    crowd = Array.from({ length: 24 }, () => ({ x: 0, z: 0 }));
    depot = new Vector3();
    rider = { x: 0, z: 0 };
    begin() {
      const s = this.state;
      s.rageStep = 0;
      s.rageSample = 0;
      s.rageSoleHits = 0;
      s.rageLeg = 0;
      s.rageLaunched = 0;
      s.rageCoast = 0;
      s.rageCrowdUntil = 0;
      s.rageWarning = 0;
      s.rageStrideX = s.x;
      s.rageStrideZ = s.z;
      s.rageStrideYaw = s.yaw;
    }
    update(dt, elapsed, remaining) {
      const start = Math.max(elapsed, stampedeTiming.windup);
      const end = Math.min(elapsed + dt, stampedeTiming.duration);
      const s = this.state;
      if (elapsed < stampedeTiming.windup) {
        if (!s.rageWarning) {
          s.rageWarning = 1;
          if (!this.chargeCrowd() && !this.seek()) this.chooseStreet();
        }
        const turn = turnSpeed * Math.min(dt, stampedeTiming.windup - elapsed);
        s.yaw += Math.max(-turn, Math.min(turn, this.bearingError()));
        this.streets.constrain(s);
        s.rageStrideYaw = s.yaw;
      }
      if (end <= start) return;
      if (!s.rageLaunched) {
        s.rageLaunched = 1;
        const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
        s.rageFootX = s.x + sin * leftFoot.plant + cos * leftFoot.side;
        s.rageFootZ = s.z + cos * leftFoot.plant - sin * leftFoot.side;
        this.startSwing(rightFoot);
        if (!s.rageCrowdUntil) this.seek();
        this.steer();
      }
      let cursor = start;
      while (true) {
        const contact = stampedeTiming.windup + (s.rageSample + 1) * stampedeTiming.step / 3;
        if (end < contact - epsilon) break;
        this.move(Math.max(0, contact - cursor));
        cursor = contact;
        s.rageSample++;
        const age = remaining + Math.max(0, end - contact);
        if (s.rageSample % 3) this.stance(s.rageSample % 3, age);
        else this.finishStride(age);
      }
      this.move(Math.max(0, end - cursor));
    }
    finishStride(age) {
      const s = this.state;
      const hits = this.plant(age);
      if (s.rageStep < s.rageCrowdUntil || s.rageStep % chargeSteps === 0 && this.chargeCrowd()) {
        this.steer();
        return;
      }
      if (s.rageCoast > 0) s.rageCoast--;
      else if (hits) {
        s.rageCoast = 1;
        s.rageGoalX = s.x + 3.6 * Math.sin(s.yaw);
        s.rageGoalZ = s.z + 3.6 * Math.cos(s.yaw);
        s.rageHunt = 0;
      } else if (!this.seek() && (s.rageHunt || s.rageStep - s.rageLegStart >= 9 || Math.hypot(s.rageGoalX - s.x, s.rageGoalZ - s.z) < 1.25)) this.chooseStreet();
      this.steer();
    }
    sampleCrowd(resting) {
      let count = 0;
      for (let i = 0; i < this.crowd.length; i++) {
        const p = this.crowd[count];
        if (!this.ctx.gameplay.targetWalker(p, false, resting)) return 0;
        let duplicate = false;
        for (let j = 0; j < count; j++) {
          if (this.crowd[j].x === p.x && this.crowd[j].z === p.z) {
            duplicate = true;
            break;
          }
        }
        if (!duplicate) count++;
      }
      return count;
    }
    chargeCrowd() {
      if (this.ctx.gameplay.passengers.available < crowdThreshold) return false;
      const unpaid = this.unpaid();
      if (unpaid > 0 && unpaid < crowdThreshold) return false;
      const count = this.sampleCrowd(unpaid === 0);
      const { gate, approachAxis: axis } = this.ctx.scene;
      const s = this.state, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      let best = 0, goal;
      for (let i = 0; i < count; i++) {
        const p = this.crowd[i];
        const dx = p.x - s.x, dz = p.z - s.z, range = Math.hypot(dx, dz);
        if (range < 2.5 || !this.streets.canTurnAt(p.x, p.z)) continue;
        const rx2 = p.x - gate.offsetX, rz2 = p.z - gate.offsetZ;
        if (rx2 * axis.x + rz2 * axis.z < gate.radius - 2 || Math.hypot(rx2, rz2) < gate.radius) continue;
        const fx = dx / range, fz = dz / range;
        let density = 0;
        for (let j = 0; j < count; j++) {
          const x = this.crowd[j].x - s.x, z = this.crowd[j].z - s.z;
          const forward = x * fx + z * fz;
          if (forward > 0 && forward <= range + 1 && Math.abs(x * fz - z * fx) < 1.5)
            density += 1 / (1 + 0.065 * forward);
        }
        if (density < 1.8) continue;
        const score = density * (1 + 0.22 * (fx * sin + fz * cos));
        if (score > best) {
          best = score;
          goal = p;
        }
      }
      if (!goal) return false;
      const rx = goal.x - gate.offsetX, rz = goal.z - gate.offsetZ;
      this.setGoal(rx * axis.x + rz * axis.z - gate.radius, rx * axis.z - rz * axis.x);
      s.rageCrowdUntil = s.rageStep + chargeSteps;
      s.rageCoast = 0;
      return true;
    }
    seek() {
      if (this.target(false)) return true;
      return !this.ctx.read.stations.some(dispatching) && this.target(true);
    }
    target(stationCrowds) {
      const s = this.state;
      const { gate, approachAxis: axis } = this.ctx.scene;
      const foot = s.rageStep % 2 === 0 ? rightFoot : leftFoot;
      const reach = speed * stampedeTiming.step + foot.plant;
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      this.rider.x = s.x + sin * reach + cos * foot.side;
      this.rider.z = s.z + cos * reach - sin * foot.side;
      if (!this.ctx.gameplay.targetWalker(this.rider, true, stationCrowds)) return false;
      if (this.aimAtRider(stationCrowds)) return true;
      this.rider.x = gate.offsetX + axis.x * (gate.radius + 1.5);
      this.rider.z = gate.offsetZ + axis.z * (gate.radius + 1.5);
      return this.ctx.gameplay.targetWalker(this.rider, true, stationCrowds) && this.aimAtRider(stationCrowds);
    }
    aimAtRider(stationCrowds) {
      const { gate, approachAxis: axis } = this.ctx.scene;
      const rx = this.rider.x - gate.offsetX, rz = this.rider.z - gate.offsetZ;
      const depth = rx * axis.x + rz * axis.z - gate.radius, side = rx * axis.z - rz * axis.x;
      const radius = Math.hypot(rx, rz);
      if (radius < gate.radius - 0.1 || depth < -2) return false;
      const s = this.state;
      const dx = this.rider.x - s.x, dz = this.rider.z - s.z;
      const range = Math.max(0.01, Math.hypot(dx, dz));
      const fx = dx / range, fz = dz / range;
      const foot = s.rageStep % 2 === 0 ? rightFoot : leftFoot;
      const lead = stationCrowds ? 0 : Math.min(stampedeTiming.step * 1.65, Math.max(0, radius - gate.radius));
      const aimX = -fz * foot.side - lead * rx / radius;
      const aimZ = fx * foot.side - lead * rz / radius;
      this.setGoal(depth + aimX * axis.x + aimZ * axis.z, side + aimX * axis.z - aimZ * axis.x);
      s.rageHunt = 1;
      return true;
    }
    chooseStreet() {
      const s = this.state;
      const { gate, approachAxis: axis } = this.ctx.scene;
      const stations = this.ctx.read.stations;
      const departures = stations.some(dispatching);
      for (let n = 0; n < stations.length; n++) {
        const station2 = stations[(s.rageLeg + n) % stations.length];
        if (station2.level <= 0 || departures && !dispatching(station2) || !this.ctx.scene.stationCenter(station2.slot, this.depot)) continue;
        const dx = this.depot.x - gate.offsetX, dz = this.depot.z - gate.offsetZ;
        const depth = dx * axis.x + dz * axis.z - gate.radius, side = dx * axis.z - dz * axis.x;
        const outward = (s.rageLeg + n) % (2 * stations.length) < stations.length;
        const reach = outward ? 1 : 0.28;
        this.setGoal(depth * reach + (outward ? 1.4 : 0.25), side * reach);
        if (Math.hypot(s.rageGoalX - s.x, s.rageGoalZ - s.z) < 1.8) {
          const otherEnd = outward ? 0.28 : 1;
          this.setGoal(depth * otherEnd, side * otherEnd);
        }
        s.rageLeg += n + 1;
        return;
      }
      const stop = crossings[s.rageLeg++ % crossings.length];
      this.setGoal(stop[0], stop[1]);
      if (Math.hypot(s.rageGoalX - s.x, s.rageGoalZ - s.z) < 2) {
        const next = crossings[s.rageLeg++ % crossings.length];
        this.setGoal(next[0], next[1]);
      }
    }
    setGoal(depth, side) {
      const s = this.state;
      const { gate, approachAxis: axis } = this.ctx.scene;
      const along = gate.radius + Math.max(-2, depth);
      const across = side;
      const clear = Math.max(1, (gate.radius + 0.65) / Math.max(1e-3, Math.hypot(along, across)));
      s.rageGoalX = gate.offsetX + (axis.x * along + axis.z * across) * clear;
      s.rageGoalZ = gate.offsetZ + (axis.z * along - axis.x * across) * clear;
      s.rageLegStart = s.rageStep;
      s.rageHunt = 0;
    }
    bearingError() {
      const s = this.state;
      const target = this.streets.route(s.x, s.z, s.rageGoalX, s.rageGoalZ);
      const desired = Math.atan2(target.x - s.x, target.z - s.z);
      return Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
    }
    steer() {
      const s = this.state;
      const delta = this.bearingError();
      s.rageSpeed = speed * (1 - 0.4 * Math.min(1, Math.abs(delta)));
      s.rageTurn = Math.max(-turnSpeed, Math.min(turnSpeed, delta / stampedeTiming.step));
    }
    move(dt) {
      if (dt <= 0) return;
      const s = this.state;
      const { gate } = this.ctx.scene;
      const halfTurn = s.rageTurn * dt * 0.5;
      const distance = s.rageSpeed * dt * (Math.abs(halfTurn) > 1e-8 ? Math.sin(halfTurn) / halfTurn : 1);
      const dx = Math.sin(s.yaw + halfTurn) * distance, dz = Math.cos(s.yaw + halfTurn) * distance;
      const rx = s.x - gate.offsetX, rz = s.z - gate.offsetZ;
      const rim = Math.min(gate.radius + 0.65, Math.hypot(rx, rz));
      const clear = Math.max(1, rim / Math.max(1e-3, Math.hypot(rx + dx, rz + dz)));
      s.x = gate.offsetX + (rx + dx) * clear;
      s.z = gate.offsetZ + (rz + dz) * clear;
      s.yaw += 2 * halfTurn;
      this.streets.constrain(s);
    }
    startSwing(foot) {
      const s = this.state, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      s.rageSwingHits = 0;
      s.rageSwingX = s.x + sin * foot.lift + cos * foot.side;
      s.rageSwingZ = s.z + cos * foot.lift - sin * foot.side;
    }
    plant(age) {
      const s = this.state;
      const { side, plant: fore } = s.rageStep % 2 === 0 ? rightFoot : leftFoot;
      const prevSin = Math.sin(s.rageStrideYaw), prevCos = Math.cos(s.rageStrideYaw);
      const startX = s.rageSwingX ?? s.rageStrideX + prevSin * fore + prevCos * side;
      const startZ = s.rageSwingZ ?? s.rageStrideZ + prevCos * fore - prevSin * side;
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      const x = s.x + sin * fore + cos * side, z = s.z + cos * fore - sin * side;
      s.rageStrideX = s.x;
      s.rageStrideZ = s.z;
      s.rageStrideYaw = s.yaw;
      const swingHits = s.rageSwingHits ?? 0;
      this.startSwing(s.rageStep % 2 === 0 ? leftFoot : rightFoot);
      s.rageStep++;
      s.rageFootX = x;
      s.rageFootZ = z;
      const landed = this.hits(startX, startZ, x, z, s.yaw, 5 - swingHits, age, true);
      s.rageSoleHits = swingHits + landed;
      return landed;
    }
    stance(third, age) {
      const s = this.state;
      const foot = s.rageStep % 2 === 1 ? rightFoot : leftFoot;
      const { side } = foot, fore = third === 1 ? foot.firstThird : foot.secondThird;
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      const x = s.x + sin * fore + cos * side, z = s.z + cos * fore - sin * side;
      const fromX = s.rageFootX, fromZ = s.rageFootZ;
      s.rageFootX = x;
      s.rageFootZ = z;
      s.rageSoleHits += this.hits(fromX, fromZ, x, z, s.yaw, 5 - s.rageSoleHits, age, false);
      if (third === 2) {
        const swing = s.rageStep % 2 === 0 ? rightFoot : leftFoot;
        const kickX = s.x + sin * swing.swing + cos * swing.side;
        const kickZ = s.z + cos * swing.swing - sin * swing.side;
        if (s.rageSwingX !== void 0)
          s.rageSwingHits = this.hits(s.rageSwingX, s.rageSwingZ, kickX, kickZ, s.yaw, 3, age, false, Math.sign(swing.side));
        s.rageSwingX = kickX;
        s.rageSwingZ = kickZ;
      }
    }
    hits(ax, az, x, z, yaw, limit, age, plant, kickSide = 0) {
      let hits = 0, pending = 0;
      if (limit > 0 && this.ctx.gameplay.passengers.available) {
        const unpaid = this.unpaid();
        if (unpaid) hits = this.ctx.gameplay.hitWalkers(ax, az, x, z, 0.46, limit, false);
        if (hits < limit) hits += this.ctx.gameplay.hitWalkers(ax, az, x, z, 0.46, limit - hits, true);
        if (hits) pending = Math.max(0, Math.min(hits, hits - (unpaid - this.unpaid())));
      }
      if (hits && kickSide) this.onStep((ax + x) / 2, (az + z) / 2, yaw, hits, age, pending, kickSide);
      else if (hits || plant) this.onStep(x, z, yaw, hits, age, pending);
      return hits;
    }
    unpaid() {
      let count = 0;
      for (const station2 of this.ctx.read.stations) count += station2.unpaidWalkers;
      return count;
    }
  };

  // src/lte/eventClass/dinosaur-breakout/TransportCage.ts
  function ease(start, end, time) {
    const t = Math.max(0, Math.min(1, (time - start) / (end - start)));
    return t * t * (3 - 2 * t);
  }
  var cageLanding = 0.22;
  var dropHeight = 2.4;
  var bounceSeconds = 0.17;
  function landing(seconds) {
    if (seconds < cageLanding) {
      const fall = seconds / cageLanding;
      return { lift: dropHeight * (1 - fall * fall), squash: 1 + 0.07 * fall * fall };
    }
    const after = seconds - cageLanding, phase = Math.PI * after / bounceSeconds;
    return {
      lift: 0.18 * Math.exp(-7 * after) * Math.abs(Math.sin(phase)),
      squash: 1 - 0.18 * Math.exp(-9 * after) * Math.cos(2 * phase)
    };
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
      this.root.name = "Dinosaur transport cage";
      this.root.visible = false;
      scene.root.add(this.root);
    }
    pose(x, z, yaw, escaping2, seconds) {
      const { lift: drop, squash } = escaping2 ? { lift: 0, squash: 1 } : landing(seconds);
      const open = escaping2 ? ease(0.12, 0.43, seconds) : 1 - ease(0.34, 0.66, seconds);
      this.door.rotation.y = -1.82 * open;
      const spread = 1 / Math.sqrt(squash);
      this.root.scale.set(spread, squash, spread);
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

  // src/lte/eventClass/dinosaur-breakout/DinosaurRecovery.ts
  var station = new Vector3();
  function holdingBay(scene, out = { x: 0, z: 0, yaw: 0 }) {
    const { gate, approachAxis: axis } = scene;
    let lastStopDepth = gate.radius, lastStopSide = 0;
    for (let slot = 0; scene.stationCenter(slot, station); slot++) {
      const x = station.x - gate.offsetX, z = station.z - gate.offsetZ;
      const depth2 = x * axis.x + z * axis.z;
      if (depth2 > lastStopDepth) {
        lastStopDepth = depth2;
        lastStopSide = x * axis.z - z * axis.x;
      }
    }
    const depth = lastStopDepth + 7;
    const side = -2 * Math.sign(lastStopSide);
    out.x = gate.offsetX + axis.x * depth + axis.z * side;
    out.z = gate.offsetZ + axis.z * depth - axis.x * side;
    out.yaw = Math.atan2(-axis.z, axis.x);
    return out;
  }
  function ease2(start, end, age) {
    const t = Math.max(0, Math.min(1, (age - start) / (end - start)));
    return t * t * (3 - 2 * t);
  }
  var recovery = {
    crateDrop: 3.18,
    travel: (age) => ease2(0.94, 2.12, age),
    lift: (age) => 3.2 * (ease2(0.32, 0.94, age) - ease2(2.12, 2.8, age)),
    reel: (age) => 1 - ease2(0, 0.32, age) + ease2(2.8, 3.18, age)
  };
  function frameGeometry(build) {
    const box = new BoxGeometry(1, 1, 1);
    const unit = box.toNonIndexed();
    box.dispose();
    const vertices = [], normals = [], colors = [];
    const up = new Vector3(0, 1, 0), axis = new Vector3(), side = new Vector3(), face = new Vector3();
    const color = new Color();
    build((a, b, width, depth, tint) => {
      axis.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const length = axis.length();
      axis.divideScalar(length);
      if (Math.abs(axis.z) < 0.95) side.set(0, 0, 1).cross(axis).normalize();
      else side.copy(up).cross(axis).normalize();
      face.crossVectors(side, axis);
      color.setHex(tint);
      const pos = unit.attributes.position, n = unit.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) * width, y = (pos.getY(i) + 0.5) * length, z = pos.getZ(i) * depth;
        vertices.push(a[0] + side.x * x + axis.x * y + face.x * z, a[1] + side.y * x + axis.y * y + face.y * z, a[2] + side.z * x + axis.z * y + face.z * z);
        const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
        normals.push(side.x * nx + axis.x * ny + face.x * nz, side.y * nx + axis.y * ny + face.y * nz, side.z * nx + axis.z * ny + face.z * nz);
        colors.push(color.r, color.g, color.b);
      }
    });
    unit.dispose();
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geo.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
    return geo;
  }
  function createRecoveryRig(scene) {
    const paint = scene.paint(0.78);
    return scene.buildParts(() => {
      const pad = scene.clay(frameGeometry((bar) => {
        for (const x of [-1, 1]) for (const z of [-1, 1]) {
          const end = [1.23 * x, 0.026, 2.65 * z];
          bar([end[0], 0.026, 1.99 * z], end, 0.13, 0.025, 13211472);
          bar([0.7 * x, 0.026, end[2]], end, 0.025, 0.13, 13211472);
        }
      }), paint);
      pad.name = "Holding bay corners";
      const bay = holdingBay(scene);
      pad.position.set(bay.x, 0, bay.z);
      pad.rotation.y = bay.yaw;
      const sling = scene.clay(frameGeometry((bar) => {
        for (const z of [-0.49, 0.5]) {
          bar([-0.57, 0.98, z], [0.57, 0.98, z], 0.07, 0.15, 15180092);
          for (const x of [-1, 1]) {
            bar([x * 0.55, 0.98, z], [x * 0.71, 1.6, z], 0.075, 0.16, 15180092);
            bar([x * 0.71, 1.6, z], [x * 0.71, 2.43, z], 0.075, 0.16, 16170835);
            bar([x * 0.71, 2.43, z], [x * 0.18, 2.99, 0], 0.048, 0.054, 5330764);
          }
        }
        bar([-0.25, 2.98, 0], [0.25, 2.98, 0], 0.25, 0.27, 12551482);
      }), paint);
      sling.name = "Ranger recovery sling";
      sling.visible = false;
      const cable = scene.clay(frameGeometry((bar) => bar([0, 0, 0], [0, 1, 0], 0.045, 0.048, 5725264)), paint);
      cable.name = "Ranger winch cable";
      cable.position.y = 3.05;
      sling.add(cable);
      const cameraUp = new Vector3(), top = new Vector3();
      function placeSling(x, lift, z, yaw, age) {
        const camera = scene.camera;
        cameraUp.setFromMatrixColumn(camera.matrixWorld, 1);
        const ceiling = top.set(0, 1.08, 0.5).unproject(camera).dot(cameraUp);
        sling.position.set(x, lift, z);
        const toEdge = Math.max(0, ceiling - sling.position.dot(cameraUp));
        sling.position.addScaledVector(cameraUp, toEdge * recovery.reel(age));
        sling.rotation.y = yaw;
        cable.quaternion.copy(sling.quaternion).invert().multiply(camera.quaternion);
        const hookHeight = sling.position.dot(cameraUp) + cable.position.y * cameraUp.y;
        cable.scale.y = Math.max(0.01, ceiling - hookHeight);
      }
      function placePad() {
        holdingBay(scene, bay);
        pad.position.set(bay.x, 0, bay.z);
      }
      return { pad, sling, placePad, placeSling };
    });
  }

  // src/lte/eventClass/dinosaur-breakout/DinosaurArt.ts
  var clipNames = { walk: "Walk", bite: "Bite", caged: "Idle", escape: "Escape", rage: "Walk" };
  var biteCatch = 0.64;
  var biteRelease = 1.18;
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
    const actor = new Group(), carriedBody = new Group();
    const { pad, sling, placePad, placeSling } = createRecoveryRig(ctx.scene);
    actor.add(carriedBody);
    const bodyShadow = footprint(false), crateShadow = footprint(true);
    const shadow = contactShadow(ctx.scene.output, bodyShadow);
    actor.add(shadow);
    const frustum = new Frustum(), bounds = new Box3(), viewProjection = new Matrix4();
    const loader = new GLTFLoader(), files = [];
    const actions = /* @__PURE__ */ new Map();
    const catchGrip = new Vector3(), releaseGrip = new Vector3();
    const chargeBones = [];
    let chargeApplied = false;
    let grip;
    let cage;
    let mixer, active;
    let disposed = false, transported = false, mode = "walk", seconds = 0;
    function sampleMotion(next, elapsed) {
      if (chargeApplied) {
        for (const { bone, sampled } of chargeBones) bone.quaternion.copy(sampled);
        chargeApplied = false;
      }
      const action = actions.get(next);
      if (action !== active) {
        active?.stop();
        active = action.reset().play();
        active.paused = true;
      }
      const length = action.getClip().duration;
      const runSteps = Math.max(0, elapsed - stampedeTiming.windup) / stampedeTiming.step;
      if (next === "rage") action.time = runSteps % 2 * length / 2;
      else action.time = next === "walk" || next === "caged" ? elapsed % length : Math.max(0, Math.min(length, elapsed));
      mixer.update(0);
      if (next === "rage") {
        const warning = Math.min(1, Math.max(0, elapsed / stampedeTiming.windup));
        const roar = Math.sin(warning * Math.PI) ** 2;
        const lean = warning * warning * (3 - 2 * warning);
        const bounce = (1 - Math.cos(runSteps * Math.PI * 2)) * 0.5;
        for (const { bone, sampled } of chargeBones) {
          sampled.copy(bone.quaternion);
          let pitch = 0;
          switch (bone.name) {
            case "Spine":
              pitch = 0.12 * lean - 0.14 * roar;
              break;
            case "Neck":
              pitch = (0.24 - 0.11 * bounce) * lean - 0.31 * roar;
              break;
            case "Head":
              pitch = (0.045 + 0.04 * bounce) * lean - 0.13 * roar;
              break;
            case "Jaw":
              pitch = 0.06 * lean + 0.4 * roar;
              break;
            default:
              pitch = 0.3 * lean - 0.1 * roar;
          }
          bone.rotateX(pitch);
        }
        chargeApplied = true;
      }
    }
    function showPose() {
      if (!mixer || !cage) return;
      placePad();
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
      const delivery = mode === "caged" && transported;
      const cageAge = delivery ? seconds - recovery.crateDrop : seconds;
      const lift = delivery && cageAge < 0 ? recovery.lift(seconds) : 0;
      carriedBody.position.y = lift;
      sling.visible = actor.visible && delivery && cageAge < 0;
      if (sling.visible) placeSling(x, lift, z, yaw, seconds);
      cage.root.visible = actor.visible && (mode === "caged" && cageAge >= 0 || mode === "escape");
      if (!actor.visible && mode !== "bite") return;
      const skidsOnGround = mode === "caged" && cageAge >= cageLanding || mode === "escape" && seconds < 0.45;
      shadow.geometry = skidsOnGround ? crateShadow : bodyShadow;
      shadow.scale.setScalar(1 - 0.08 * lift);
      sampleMotion(mode, seconds);
      if (cage.root.visible) cage.pose(x, z, yaw, mode === "escape", cageAge);
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      actor.removeFromParent();
      pad.visible = sling.visible = false;
      if (cage) cage.root.visible = false;
      mixer?.stopAllAction();
      if (mixer) mixer.uncacheRoot(mixer.getRoot());
      actions.clear();
      chargeBones.length = 0;
      grip = void 0;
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
      carriedBody.add(dinosaur.scene);
      mixer = new AnimationMixer(dinosaur.scene);
      for (const mode2 of Object.keys(clipNames)) {
        const clip = dinosaur.animations.find((clip2) => clip2.name === clipNames[mode2]);
        if (!clip) throw Error("Missing dinosaur animation " + clipNames[mode2]);
        actions.set(mode2, mixer.clipAction(clip));
      }
      for (const name of ["Spine", "Neck", "Head", "Jaw", "ArmL", "ArmR"]) {
        const bone = dinosaur.scene.getObjectByName(name);
        if (!bone) throw Error("Missing Allosaurus charge joint " + name);
        chargeBones.push({ bone, sampled: bone.quaternion.clone() });
      }
      grip = dinosaur.scene.getObjectByName("MouthGrip");
      if (!grip) throw Error("Missing Allosaurus jaw grip socket");
      sampleMotion("bite", biteCatch);
      actor.worldToLocal(grip.getWorldPosition(catchGrip));
      sampleMotion("bite", biteRelease);
      actor.worldToLocal(grip.getWorldPosition(releaseGrip));
      cage = new TransportCage(ctx.scene, enclosure);
      ctx.scene.root.add(actor);
      showPose();
    }).catch((error) => {
      dispose();
      throw error;
    });
    return {
      ready,
      mouthPosition(out, biteSeconds) {
        if (!grip || disposed) return false;
        if (biteSeconds === biteCatch || biteSeconds === biteRelease) {
          actor.localToWorld(out.copy(biteSeconds === biteCatch ? catchGrip : releaseGrip));
        } else if (biteSeconds !== void 0) {
          sampleMotion("bite", biteSeconds);
          grip.getWorldPosition(out);
          sampleMotion(mode, seconds);
        } else {
          if (!actor.visible && mode !== "bite") sampleMotion(mode, seconds);
          grip.getWorldPosition(out);
        }
        return true;
      },
      pose(x, z, yaw, next, elapsed, delivery = false) {
        transported = delivery;
        actor.position.set(x, 0, z);
        actor.rotation.y = yaw;
        mode = next;
        seconds = elapsed;
        showPose();
      },
      dispose
    };
  }

  // src/lte/eventClass/dinosaur-breakout/DinosaurStreets.ts
  var bodyLength = 2.35;
  var bodyWidth = 0.68;
  var planningMargin = Math.hypot(bodyLength, bodyWidth) + 0.03;
  var cornerGap = 0.08;
  function entry(u, v, endU, endV, back, front, width) {
    const du = endU - u, dv = endV - v;
    const a = Math.abs(du) < 1e-8, b = Math.abs(dv) < 1e-8;
    if (a && (u <= back || u >= front) || b && Math.abs(v) >= width) return Infinity;
    const u0 = a ? -Infinity : ((du > 0 ? back : front) - u) / du;
    const u1 = a ? Infinity : ((du > 0 ? front : back) - u) / du;
    const v0 = b ? -Infinity : ((dv > 0 ? -width : width) - v) / dv;
    const v1 = b ? Infinity : ((dv > 0 ? width : -width) - v) / dv;
    const start = Math.max(0, u0, v0);
    return start < Math.min(1, u1, v1) ? start : Infinity;
  }
  var DinosaurStreets = class {
    lanes = [];
    corners = [];
    dirty = true;
    goal = { x: 0, z: 0 };
    target = { x: 0, z: 0 };
    finalLeg = true;
    // Reserve each parked vehicle plus the ground it sweeps straight out and back.
    addStation(stop, box, parkedX2, travel) {
      stop.updateWorldMatrix(true, false);
      const m = stop.matrixWorld.elements, scale = Math.hypot(m[0], m[2]);
      this.dirty = true;
      for (let i = 0; i < 4; i++) this.corners.push({ x: 0, z: 0, edges: [], cost: Infinity, visited: false });
      this.lanes.push({
        stop,
        x: m[12],
        z: m[14],
        axisX: m[0] / scale,
        axisZ: m[2] / scale,
        back: (parkedX2 + box.min.x - travel) * scale,
        front: (parkedX2 + box.max.x) * scale,
        halfWidth: Math.max(-box.min.z, box.max.z) * Math.hypot(m[8], m[10])
      });
    }
    refresh() {
      for (const lane of this.lanes) {
        lane.stop.updateWorldMatrix(true, false);
        const m = lane.stop.matrixWorld.elements;
        if (m[12] !== lane.x || m[14] !== lane.z) this.dirty = true;
        lane.x = m[12];
        lane.z = m[14];
      }
    }
    clear(x, z, endX, endZ) {
      for (const { x: cx, z: cz, axisX: ax, axisZ: az, front, back, halfWidth } of this.lanes) {
        const u = (x - cx) * ax + (z - cz) * az, v = (z - cz) * ax - (x - cx) * az;
        const endU = (endX - cx) * ax + (endZ - cz) * az, endV = (endZ - cz) * ax - (endX - cx) * az;
        if (entry(u, v, endU, endV, back - planningMargin, front + planningMargin, halfWidth + planningMargin) < Infinity)
          return false;
      }
      return true;
    }
    canTurnAt(x, z) {
      return this.clear(x, z, x, z);
    }
    // Parked traffic and wheel upgrades move infrequently. Keep the visibility graph until a stop moves.
    rebuild() {
      let i = 0;
      for (const lane of this.lanes) {
        for (const u of [lane.back - planningMargin - cornerGap, lane.front + planningMargin + cornerGap])
          for (const v of [-1, 1]) {
            const corner = this.corners[i++], side = v * (lane.halfWidth + planningMargin + cornerGap);
            corner.x = lane.x + lane.axisX * u - lane.axisZ * side;
            corner.z = lane.z + lane.axisZ * u + lane.axisX * side;
            corner.edges.length = 0;
          }
      }
      for (let i2 = 0; i2 < this.corners.length; i2++) {
        const a = this.corners[i2];
        for (let j = 0; j < i2; j++) {
          const b = this.corners[j];
          if (this.clear(a.x, a.z, b.x, b.z)) {
            a.edges.push(j);
            b.edges.push(i2);
          }
        }
      }
      this.dirty = false;
    }
    // Inside two overlapping turning margins, the nearest open edge can be across a car.
    // Test the whole exit with the dinosaur facing along it. A body already in a margin
    // can leave on its current side, but cannot cross the lane to reach the opposite edge.
    canExit(x, z, endX, endZ) {
      const dx = endX - x, dz = endZ - z, length = Math.hypot(dx, dz);
      if (length < 1e-6) return false;
      for (const lane of this.lanes) {
        const { axisX: ax, axisZ: az, front, back, halfWidth } = lane;
        const u = (x - lane.x) * ax + (z - lane.z) * az, v = (z - lane.z) * ax - (x - lane.x) * az;
        const du = dx * ax + dz * az, dv = dz * ax - dx * az;
        const along = Math.abs(du) / length, across = Math.abs(dv) / length;
        const nose = along * bodyLength + across * bodyWidth, side = across * bodyLength + along * bodyWidth;
        if (entry(u, v, u + du, v + dv, back - nose, front + nose, halfWidth + side) === Infinity) continue;
        if (u > front && du >= -1e-8 || u < back && du <= 1e-8 || Math.abs(v) > halfWidth && v * dv >= -1e-8) continue;
        return false;
      }
      return true;
    }
    // Place an obstructed patrol goal (or a hip restored against a car) on the nearest open edge.
    accessible(x, z, out, escaping2 = false) {
      out.x = x;
      out.z = z;
      if (this.clear(x, z, x, z)) return;
      let best = Infinity;
      const consider = (cx, cz) => {
        const distance = (cx - x) ** 2 + (cz - z) ** 2;
        if (distance < best && this.clear(cx, cz, cx, cz) && (!escaping2 || this.canExit(x, z, cx, cz))) {
          best = distance;
          out.x = cx;
          out.z = cz;
        }
      };
      for (const lane of this.lanes) {
        const { axisX: ax, axisZ: az } = lane;
        const u = (x - lane.x) * ax + (z - lane.z) * az, v = (z - lane.z) * ax - (x - lane.x) * az;
        const back = lane.back - planningMargin - cornerGap, front = lane.front + planningMargin + cornerGap;
        const width = lane.halfWidth + planningMargin + cornerGap;
        const du = Math.min(front, Math.max(back, u)), dv = Math.min(width, Math.max(-width, v));
        consider(lane.x + ax * du - az * width, lane.z + az * du + ax * width);
        consider(lane.x + ax * du + az * width, lane.z + az * du - ax * width);
        consider(lane.x + ax * front - az * dv, lane.z + az * front + ax * dv);
        consider(lane.x + ax * back - az * dv, lane.z + az * back + ax * dv);
      }
    }
    route(x, z, goalX, goalZ) {
      const out = this.target;
      this.finalLeg = true;
      if (this.clear(x, z, goalX, goalZ)) {
        out.x = goalX;
        out.z = goalZ;
        return out;
      }
      this.accessible(x, z, out, true);
      if (out.x !== x || out.z !== z) {
        this.finalLeg = false;
        return out;
      }
      this.accessible(goalX, goalZ, this.goal);
      out.x = this.goal.x;
      out.z = this.goal.z;
      if (this.clear(x, z, out.x, out.z)) return out;
      if (this.dirty) this.rebuild();
      for (const c of this.corners) {
        c.visited = false;
        c.cost = this.clear(c.x, c.z, out.x, out.z) ? Math.hypot(c.x - out.x, c.z - out.z) : Infinity;
      }
      let best = Infinity;
      while (true) {
        let next;
        for (const c of this.corners) if (!c.visited && c.cost < (next?.cost ?? best)) next = c;
        if (!next) break;
        next.visited = true;
        const distance = next.cost + Math.hypot(next.x - x, next.z - z);
        if (distance < best && this.clear(x, z, next.x, next.z)) {
          best = distance;
          out.x = next.x;
          out.z = next.z;
          this.finalLeg = false;
        }
        for (const index of next.edges) {
          const c = this.corners[index];
          c.cost = Math.min(c.cost, next.cost + Math.hypot(next.x - c.x, next.z - c.z));
        }
      }
      return out;
    }
    // Project the entire nose-to-tail footprint, including turns in place and attack lunges.
    // Each movement slice is at most 0.1 s, shorter than the narrowest vehicle crossing.
    constrain(s) {
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      for (let pass = 0; pass < this.lanes.length; pass++) {
        let moved = false;
        for (const lane of this.lanes) {
          const { axisX: ax, axisZ: az } = lane;
          const along = Math.abs(fx * ax + fz * az), across = Math.abs(fz * ax - fx * az);
          const u = (s.x - lane.x) * ax + (s.z - lane.z) * az, v = (s.z - lane.z) * ax - (s.x - lane.x) * az;
          const extent = along * bodyLength + across * bodyWidth;
          const front = lane.front + extent - u, back = u - (lane.back - extent);
          const side = lane.halfWidth + across * bodyLength + along * bodyWidth - Math.abs(v);
          if (Math.min(front, back, side) <= 0) continue;
          if (side < Math.min(front, back)) {
            const shift = (Math.sign(v) || 1) * (side + 1e-3);
            s.x -= az * shift;
            s.z += ax * shift;
          } else {
            const shift = front < back ? front + 1e-3 : -back - 1e-3;
            s.x += ax * shift;
            s.z += az * shift;
          }
          moved = true;
        }
        if (!moved) break;
      }
    }
  };

  // src/lte/eventClass/dinosaur-breakout/DinosaurEncounter.ts
  var walking = 0;
  var biting = 1;
  var caged = 2;
  var escaping = 3;
  var retiredKick = 4;
  var raging = 5;
  var escapeSeconds = 1.2;
  var ragePeriod = 30;
  var bite = { contact: 0.64, length: 1.55, forward: 1.95, side: 0, radius: 0.4 };
  var stepInterval = 34 / 24;
  var walkSpeed = 1.07 / stepInterval;
  var lossCooldown = 3;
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
    constructor(ctx, pose, cageSeconds, impact, rageEffects, streets = new DinosaurStreets()) {
      this.ctx = ctx;
      this.pose = pose;
      this.cageSeconds = cageSeconds;
      this.impact = impact;
      this.rageEffects = rageEffects;
      this.streets = streets;
      this.bay = holdingBay(ctx.scene);
      this.state = ctx.gameplay.state;
      this.stampede = new DinosaurStampede(ctx, (...args) => this.rageEffects?.step(...args), streets);
    }
    ctx;
    pose;
    cageSeconds;
    impact;
    rageEffects;
    streets;
    state;
    prey = { x: 0, z: 0 };
    stance = { x: 0, z: 0 };
    previousRider = { x: Infinity, z: Infinity };
    holdRider = false;
    victim = { x: 0, z: 0 };
    remaining = 0;
    tracking = false;
    nextSearch = 0;
    stampede;
    bay;
    resume(restoreVisual) {
      this.resetPursuit();
      const s = this.state;
      s.rageClock ??= 0;
      if (s.phase === retiredKick) Object.assign(s, { phase: walking, age: 0, biteWait: 0.85 });
      delete s.nextKick;
      delete s.chainedCatch;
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
      if (s.phase === caged || s.phase === escaping) Object.assign(s, holdingBay(this.ctx.scene, this.bay));
      else this.streets.constrain(s);
      if (!this.capture() && s.phase !== caged && s.phase !== escaping) {
        this.offer();
        if (restoreVisual && s.phase !== raging && s.cooldown > 0 && s.throwX !== void 0)
          this.showLastHit(restoreVisual, lossCooldown - s.cooldown);
      }
      this.draw();
    }
    offer() {
      this.ctx.gameplay.offer({
        title: "Cage the dinosaur",
        description: "Stop stampedes and protect fares for 5 minutes.",
        videoDismissed: "Finish the video to cage the dinosaur.",
        instance: this.state.round,
        header: "event",
        icon: cageIcon,
        useActionArt: true
      });
    }
    capture() {
      const s = this.state;
      if (s.phase === caged || s.phase === escaping || !this.ctx.gameplay.takeAction()) return false;
      s.pickupX = s.x;
      s.pickupZ = s.z;
      s.pickupYaw = s.yaw;
      Object.assign(s, holdingBay(this.ctx.scene, this.bay));
      s.phase = caged;
      s.rageClock = 0;
      s.age = 0;
      this.tracking = false;
      this.resetPursuit();
      this.ctx.gameplay.offer();
      return true;
    }
    update(seconds) {
      const s = this.state;
      if (s.phase === caged || s.phase === escaping) Object.assign(s, holdingBay(this.ctx.scene, this.bay));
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
        } else if (s.phase === raging) {
          const dt = Math.min(seconds, 0.1, stampedeTiming.duration - s.age);
          seconds -= dt;
          this.stampede.update(dt, s.age, seconds);
          s.age += dt;
          s.rageClock = s.age;
          if (s.age >= stampedeTiming.duration - 1e-9) {
            s.phase = walking;
            s.rageClock = stampedeTiming.duration;
            s.age = 0;
            s.biteWait = 0.85;
            this.tracking = false;
            this.nextSearch = 0;
          }
        } else {
          const attacking = s.phase === biting;
          const dt = Math.min(seconds, 0.1, ragePeriod - s.rageClock, attacking ? bite.length - s.age : Infinity);
          seconds -= dt;
          this.remaining = seconds;
          s.cooldown = Math.max(0, s.cooldown - dt);
          s.biteWait = Math.max(0, s.biteWait - dt);
          s.rageClock += dt;
          if (attacking) this.attack(dt);
          else this.walk(dt);
          if (s.rageClock >= ragePeriod - 1e-9) {
            s.phase = raging;
            s.age = s.rageClock = s.cooldown = 0;
            this.stampede.begin();
            this.rageEffects?.start(s.x, s.z, seconds);
          }
        }
      }
      this.draw();
    }
    walk(dt) {
      const s = this.state;
      const { gate, approachAxis: axis } = this.ctx.scene;
      const { forward: reach, side: lateral } = bite;
      const hunting = s.cooldown < 1.8 && this.ctx.gameplay.passengers.available >= 2;
      this.nextSearch -= dt;
      if (this.nextSearch <= 0) {
        this.nextSearch = 0.1;
        this.tracking = hunting && this.walkingTarget(reach, lateral);
        if (!this.tracking) this.resetPursuit();
      }
      const toPreyX = this.prey.x - s.x, toPreyZ = this.prey.z - s.z;
      const preyRange = Math.hypot(toPreyX, toPreyZ);
      const aim = this.holdRider && preyRange < 0.05 ? s.yaw : Math.atan2(toPreyX, toPreyZ) - Math.atan2(lateral, reach);
      const chasing = hunting && this.tracking && preyRange < 8 && (preyRange > 0.35 || this.holdRider) && this.biteStance(aim);
      const [depth, side] = patrol[s.waypoint];
      const goalX = chasing ? this.stance.x : gate.offsetX + axis.x * (gate.radius + depth) + axis.z * side;
      const goalZ = chasing ? this.stance.z : gate.offsetZ + axis.z * (gate.radius + depth) - axis.x * side;
      const target = this.streets.route(s.x, s.z, goalX, goalZ);
      const dx = target.x - s.x, dz = target.z - s.z;
      const distance = Math.hypot(dx, dz);
      if (!chasing && this.streets.finalLeg && distance < 0.45) s.waypoint = (s.waypoint + 1) % patrol.length;
      const alongJaw = dx * Math.sin(aim) + dz * Math.cos(aim);
      const backingUp = this.holdRider && preyRange < reach && alongJaw < -0.95 * distance;
      const aimAtRider = chasing && this.streets.finalLeg && (distance < 0.7 || alongJaw > 0.95 * distance || backingUp);
      const desired = aimAtRider ? aim : Math.atan2(dx, dz);
      const difference = Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
      const turn = Math.max(-2.5 * dt, Math.min(2.5 * dt, difference));
      const startX = s.x, startZ = s.z;
      s.yaw += turn;
      const forwardX = Math.sin(s.yaw), forwardZ = Math.cos(s.yaw);
      if (chasing && !s.cooldown && !s.biteWait && s.rageClock + bite.length < ragePeriod && Math.hypot(
        toPreyX - reach * forwardX - lateral * forwardZ,
        toPreyZ - reach * forwardZ + lateral * forwardX
      ) < 0.85) {
        this.streets.constrain(s);
        this.resetPursuit();
        s.phase = biting;
        s.age = 0;
        this.nextSearch = 0;
        return;
      }
      const gaitSeconds = dt * (chasing ? 1.75 : 1);
      const travel = Math.min(distance, walkSpeed * gaitSeconds);
      let stride = 0;
      if (distance > 1e-3) {
        const alignment = (forwardX * dx + forwardZ * dz) / distance;
        stride = travel * (aimAtRider && preyRange < reach ? Math.abs(alignment) : Math.max(0, alignment));
        s.x += dx / distance * stride;
        s.z += dz / distance * stride;
      }
      this.streets.constrain(s);
      if (stride > 0) {
        const alongRoute = ((s.x - startX) * dx + (s.z - startZ) * dz) / distance;
        s.walk += Math.max(0, Math.min(stride, alongRoute)) / walkSpeed;
      }
    }
    // If the rider is beside a vehicle, look around them for a stance with both feet clear.
    // A rider deep inside a reserved lane should never pin the dinosaur against the bumper.
    biteStance(aim) {
      const { gate, approachAxis: axis } = this.ctx.scene;
      for (let i = 0; i < 12; i++) {
        const turn = Math.ceil(i / 2) * Math.PI / 6 * (i % 2 ? 1 : -1);
        const x = this.prey.x - Math.sin(aim + turn) * bite.forward;
        const z = this.prey.z - Math.cos(aim + turn) * bite.forward;
        if ((x - gate.offsetX) * axis.x + (z - gate.offsetZ) * axis.z < gate.radius + 0.65 || !this.streets.canTurnAt(x, z))
          continue;
        this.stance.x = x;
        this.stance.z = z;
        return true;
      }
      return false;
    }
    resetPursuit() {
      this.holdRider = false;
      this.previousRider.x = Infinity;
    }
    walkingTarget(reach, side) {
      const { x, z } = this.prey;
      if (this.holdRider && Math.hypot(x - this.state.x, z - this.state.z) < 8 && (this.targetNear(this.prey, x, z, 0.65, false) || this.targetNear(this.prey, x, z, 0.65, true))) return true;
      this.holdRider = false;
      if (!this.findRider(reach, side)) return false;
      if (this.tracking && Math.hypot(x - this.prey.x, z - this.prey.z) > 0.35) {
        this.holdRider = Math.hypot(this.prey.x - this.state.x, this.prey.z - this.state.z) < reach && Math.hypot(this.prey.x - this.previousRider.x, this.prey.z - this.previousRider.z) < 0.3;
        this.previousRider.x = x;
        this.previousRider.z = z;
      }
      return true;
    }
    findRider(reach, side) {
      const s = this.state, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      const x = s.x + sin * reach + cos * side, z = s.z + cos * reach - sin * side;
      const radius = s.phase === walking ? 8 : 2.3;
      if (this.targetNear(this.prey, x, z, radius, false) && (s.phase !== walking || Math.hypot(this.prey.x - s.x, this.prey.z - s.z) < 8)) return true;
      return this.targetNear(this.prey, x, z, radius, true);
    }
    targetNear(out, x, z, radius, stationCrowds) {
      out.x = x;
      out.z = z;
      return this.ctx.gameplay.targetWalker(out, true, stationCrowds) && Math.hypot(out.x - x, out.z - z) <= radius;
    }
    attack(dt) {
      const s = this.state, before = s.age;
      const { contact, length, forward, side, radius } = bite;
      s.age += dt;
      if (before < contact) {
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
            this.streets.constrain(s);
          }
        }
        if (s.age >= contact) this.contact(forward, side, radius, this.remaining + s.age - contact);
      }
      if (s.age >= length) {
        s.phase = walking;
        s.age = 0;
        s.biteWait = 0.85;
        this.nextSearch = 0;
      }
    }
    contact(forward, side, radius, age) {
      const { x: hipX, z: hipZ, yaw } = this.state;
      const { gameplay } = this.ctx;
      if (this.state.cooldown || gameplay.passengers.available < 2) return;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const x = hipX + sin * forward + cos * side, z = hipZ + cos * forward - sin * side;
      const stationCrowds = !this.targetNear(this.victim, x, z, radius, false);
      if (stationCrowds && !this.targetNear(this.victim, x, z, radius, true)) return;
      const { x: riderX, z: riderZ } = this.victim;
      const unpaid = this.unpaidCount();
      if (!gameplay.hitWalkers(riderX, riderZ, riderX, riderZ, 1e-4, 1, stationCrowds)) return;
      const pending = this.unpaidCount() === unpaid;
      const s = this.state;
      s.cooldown = lossCooldown - (s.age - bite.contact);
      s.throwIndex = ((s.throwIndex ?? 0) + 1) % 20;
      s.throwX = riderX;
      s.throwZ = riderZ;
      s.throwYaw = yaw;
      s.throwPending = Number(pending);
      this.showLastHit(this.impact, age);
    }
    showLastHit(show, age) {
      const s = this.state;
      show("bite", s.throwX, s.throwZ, age, s.throwYaw, !!s.throwPending, s.throwIndex % 5 === 2, false);
    }
    unpaidCount() {
      let count = 0;
      for (const station2 of this.ctx.read.stations) count += station2.unpaidWalkers;
      return count;
    }
    draw() {
      const s = this.state;
      const mode = s.phase === walking ? "walk" : s.phase === biting ? "bite" : s.phase === raging ? "rage" : s.phase === caged ? "caged" : "escape";
      if (mode === "caged" && s.pickupX !== void 0) {
        const t = recovery.travel(s.age);
        const turn = Math.atan2(Math.sin(s.yaw - s.pickupYaw), Math.cos(s.yaw - s.pickupYaw));
        this.pose(
          s.pickupX + (s.x - s.pickupX) * t,
          s.pickupZ + (s.z - s.pickupZ) * t,
          s.pickupYaw + turn * t,
          mode,
          s.age,
          true
        );
      } else this.pose(s.x, s.z, s.yaw, mode, s.phase === walking ? s.walk : s.age);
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

  // src/lte/eventClass/dinosaur-breakout/RangerStations.ts
  var fleet = ["RangerJeep", "FieldPickup", "Medical4x4", "SafariTransport", "RecoveryWrecker"];
  var parkedX = -0.72;
  var parked = new Matrix4().makeTranslation(parkedX, 0, 0);
  var RangerStations = class {
    constructor(ctx) {
      this.ctx = ctx;
      this.ready = this.load();
    }
    ctx;
    ready;
    streets = new DinosaurStreets();
    bays = [];
    disposed = false;
    async load() {
      const { scene } = this.ctx;
      const bytes = this.ctx.asset("ranger-vehicles");
      const file = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, "");
      try {
        if (this.disposed) return;
        file.scene.updateMatrixWorld(true);
        const motionGroups = [];
        scene.root.parent?.traverse((object) => {
          if (object.name === "City bus") motionGroups.push(object);
        });
        const center = new Vector3(), position = new Vector3();
        scene.buildParts(() => {
          for (const [slot, name] of fleet.entries()) {
            if (!scene.stationCenter(slot, center)) continue;
            const bus = motionGroups.find((group) => group.parent.getWorldPosition(position).distanceToSquared(center) < 1e-4);
            const stop = bus?.parent;
            const marker = stop?.getObjectByName("Bus stop sign and bench");
            if (!bus || !stop || !marker?.geometry) continue;
            const source = file.scene.getObjectByName(name);
            if (!source?.isMesh || !source.geometry.hasAttribute("color") || !source.geometry.hasAttribute("normal"))
              throw Error("Dinosaur Breakout requires a painted vehicle: " + name);
            const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld).rotateY(-Math.PI / 2);
            geometry.computeBoundingBox();
            this.streets.addStation(stop, geometry.boundingBox, parkedX, 18);
            const vehicle = scene.clay(geometry, scene.paint(0.7));
            vehicle.name = name;
            vehicle.matrixAutoUpdate = false;
            const [road] = stop.children;
            const hiddenArt = [...stop.children.filter((part) => part !== road && part !== bus), ...bus.children].filter((part) => part.visible);
            for (const part of hiddenArt) part.visible = false;
            this.bays.push({
              slot,
              vehicle,
              bus,
              stop,
              hiddenArt,
              markerGeometry: marker.geometry,
              originalBounds: marker.geometry.boundingBox
            });
            const badge = geometry.boundingBox.clone().applyMatrix4(parked);
            badge.getCenter(position);
            position.y = badge.max.y;
            marker.geometry.boundingBox = badge.set(position, position);
          }
        });
        this.update();
      } finally {
        file.scene.traverse((object) => {
          const mesh = object;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
        });
      }
    }
    update() {
      this.streets.refresh();
      const { stations } = this.ctx.read;
      for (const { slot, vehicle, bus, stop } of this.bays) {
        const locked = stations[slot].state === "locked";
        vehicle.visible = locked || bus.visible;
        if (!vehicle.visible) continue;
        const source = locked ? stop : bus;
        source.updateWorldMatrix(true, false);
        vehicle.matrix.copy(source.matrixWorld);
        if (locked) vehicle.matrix.multiply(parked);
        vehicle.matrixWorldNeedsUpdate = true;
        vehicle.paint.color.setHex(locked ? 14473682 : 16777215);
      }
    }
    dispose() {
      this.disposed = true;
      for (const bay of this.bays) {
        bay.vehicle.visible = false;
        for (const part of bay.hiddenArt) part.visible = true;
        bay.markerGeometry.boundingBox = bay.originalBounds;
      }
      this.bays.length = 0;
    }
  };

  // src/lte/eventClass/dinosaur-breakout/StampedeLossTally.ts
  var life = 1.4;
  var cell = 32;
  var columns = 6;
  var rows = 2;
  var ticketAdvance = 26;
  var minusAdvance = 14;
  var digitAdvance = 14;
  var maxGlyphs = 2 + String(Number.MAX_SAFE_INTEGER).length;
  var StampedeLossTally = class {
    constructor(ctx) {
      this.ctx = ctx;
      this.geometry.setAttribute("position", this.positions);
      this.geometry.setAttribute("uv", this.uvs);
      const indices = [];
      for (let i = 0; i < maxGlyphs * 4; i += 4) indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
      this.geometry.setIndex(indices);
      this.geometry.setDrawRange(0, 0);
      this.material.outputNode = ctx.scene.output;
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 6;
      this.mesh.visible = false;
      this.mesh.name = "Stampede passenger losses";
      ctx.scene.root.add(this.mesh);
      this.ready = this.load();
    }
    ctx;
    ready;
    geometry = new BufferGeometry();
    positions = new BufferAttribute(new Float32Array(maxGlyphs * 4 * 3), 3).setUsage(DynamicDrawUsage);
    uvs = new BufferAttribute(new Float32Array(maxGlyphs * 4 * 2), 2).setUsage(DynamicDrawUsage);
    // World-space hit feedback needs an unlit, alpha-blended surface above the moving crowd.
    material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false });
    mesh = new Mesh(this.geometry, this.material);
    disposed = false;
    age = Infinity;
    x = 0;
    z = 0;
    async load() {
      const bytes = this.ctx.asset("loss-glyphs");
      const file = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, "");
      const atlas = await file.parser.getDependency("texture", 0);
      if (this.disposed) {
        this.releaseAtlas(atlas);
        return;
      }
      atlas.colorSpace = "srgb";
      this.material.map = atlas;
      this.material.needsUpdate = true;
    }
    reset() {
      this.ctx.gameplay.state.rageLossCount = 0;
      this.mesh.visible = false;
      this.age = Infinity;
    }
    hit(x, z, hits, age) {
      if (hits <= 0) return;
      const state = this.ctx.gameplay.state;
      state.rageLossCount = (state.rageLossCount ?? 0) + hits;
      if (age >= life) return;
      this.x = x;
      this.z = z;
      this.age = age;
      this.build(state.rageLossCount);
      this.update(0);
    }
    update(dt) {
      this.age += dt;
      this.mesh.visible = this.age < life;
      if (!this.mesh.visible) return;
      const camera = this.ctx.scene.camera, pixel = 2 / (390 * camera.projectionMatrix.elements[0]);
      this.mesh.quaternion.copy(camera.quaternion);
      this.mesh.position.set(this.x, 2.65, this.z);
      const rise = 1 - Math.max(0, 1 - this.age / life) ** 2;
      this.mesh.translateY((16 + 10 * rise) * pixel);
      const pulse = Math.max(0, 1 - this.age / 0.18);
      this.mesh.scale.setScalar(pixel * (1 + 0.12 * pulse * pulse));
      this.material.opacity = Math.min(1, (life - this.age) / 0.3);
    }
    build(total) {
      const digits = String(total), width = ticketAdvance + minusAdvance + digitAdvance * digits.length;
      let x = -width / 2;
      this.glyph(0, 0, x + ticketAdvance / 2);
      x += ticketAdvance;
      this.glyph(1, 1, x + minusAdvance / 2);
      x += minusAdvance;
      for (let i = 0; i < digits.length; i++, x += digitAdvance)
        this.glyph(i + 2, digits.charCodeAt(i) - 48 + 2, x + digitAdvance / 2);
      const count = digits.length + 2;
      this.geometry.setDrawRange(0, count * 6);
      for (const attribute of [this.positions, this.uvs]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * 4 * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
    glyph(slot, index, center) {
      const i = slot * 4, left = center - cell / 2, right = center + cell / 2;
      this.positions.setXYZ(i, left, -cell / 2, 0);
      this.positions.setXYZ(i + 1, right, -cell / 2, 0);
      this.positions.setXYZ(i + 2, right, cell / 2, 0);
      this.positions.setXYZ(i + 3, left, cell / 2, 0);
      const u = index % columns / columns, v = Math.floor(index / columns) / rows;
      this.uvs.setXY(i, u, v + 1 / rows);
      this.uvs.setXY(i + 1, u + 1 / columns, v + 1 / rows);
      this.uvs.setXY(i + 2, u + 1 / columns, v);
      this.uvs.setXY(i + 3, u, v);
    }
    releaseAtlas(texture) {
      texture.dispose();
      if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) texture.image.close();
    }
    dispose() {
      this.disposed = true;
      this.mesh.removeFromParent();
      this.geometry.dispose();
      if (this.material.map) this.releaseAtlas(this.material.map);
      this.material.dispose();
    }
  };

  // src/lte/eventClass/dinosaur-breakout/StampedeEffects.ts
  var stampedeSounds = {
    stampedeRoar: [
      { waveform: "triangle", fromHz: 106, toHz: 41, attackMs: 52, holdMs: 70, decayMs: 350, gain: 0.063, delayMs: 0 },
      { waveform: "sine", noise: true, fromHz: 1080, toHz: 170, attackMs: 68, decayMs: 360, gain: 0.046, delayMs: 15 },
      { waveform: "triangle", fromHz: 193, toHz: 64, decayMs: 260, gain: 0.02, delayMs: 96 }
    ],
    stampedeFoot: [
      { waveform: "sine", fromHz: 92, toHz: 38, attackMs: 2, decayMs: 128, gain: 0.038, delayMs: 0 },
      { waveform: "sine", noise: true, fromHz: 665, toHz: 165, decayMs: 100, gain: 0.014, delayMs: 3 }
    ],
    stampedeHit: [
      { waveform: "triangle", fromHz: 174, toHz: 42, attackMs: 2, decayMs: 160, gain: 0.06, delayMs: 0 },
      { waveform: "sine", noise: true, fromHz: 1800, toHz: 300, decayMs: 130, gain: 0.033, delayMs: 5 },
      { waveform: "triangle", fromHz: 510, toHz: 162, decayMs: 125, gain: 0.016, delayMs: 23 }
    ]
  };
  var dustLife = 0.56;
  var fallLife = 0.94;
  var amber = new Color(16756531);
  var honey = new Color(16768133);
  var ochre2 = new Color(11303253);
  var clayDust = new Color(14333322);
  var dustLight = new Color(16768938);
  var circle2 = Array.from({ length: 25 }, (_, i) => [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)]);
  var saturate = (n) => Math.max(0, Math.min(1, n));
  function fallingPassenger() {
    const sphere = new SphereGeometry(1, 6, 4);
    const position = sphere.attributes.position, index = sphere.index;
    const vertices = [];
    function part(x, y, rx, ry, rz, turn) {
      const sin = Math.sin(turn), cos = Math.cos(turn);
      for (let i = 0; i < index.count; i++) {
        const j = index.getX(i), nx = position.getX(j), ny = position.getY(j), nz = position.getZ(j);
        vertices.push(
          x + cos * rx * nx - sin * ry * ny,
          y + sin * rx * nx + cos * ry * ny,
          rz * nz,
          0.76 + 0.24 * ny + 0.1 * nx + 0.08 * nz
        );
      }
    }
    part(0, 0.35, 0.225, 0.225, 0.221, 0);
    part(0, 0, 0.185, 0.218, 0.146, 0);
    for (const side of [-1, 1]) {
      part(side * 0.255, 0.044, 0.062, 0.192, 0.063, side * 0.94);
      part(side * 0.128, -0.278, 0.075, 0.205, 0.077, side * 0.25);
    }
    sphere.dispose();
    return new Float32Array(vertices);
  }
  var passenger = fallingPassenger();
  var dustSlots = 4;
  var fallSlots = 8;
  var maxVertices = dustSlots * (24 * 6 + 5 * 8 * 3 + 5 * 3) + fallSlots * passenger.length / 4 + 24 * 6 * 2;
  var StampedeEffects = class {
    constructor(ctx) {
      this.ctx = ctx;
      this.tally = new StampedeLossTally(ctx);
      this.ready = this.tally.ready;
      this.passengerColor = new Color(ctx.skin.scene.humanColor ?? "#424242");
      this.pendingColor = new Color(ctx.skin.scene.sleepingHumanColor ?? "#a61927");
      this.geometry.setAttribute("position", this.positions);
      this.geometry.setAttribute("color", this.colors);
      this.geometry.setAttribute("strength", this.strengths);
      this.geometry.setDrawRange(0, 0);
      this.material.opacityNode = TSL.attribute("strength", "float");
      this.material.outputNode = ctx.scene.output;
      this.mesh.name = "Stampede footfalls and fallen passengers";
      this.mesh.visible = false;
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 5;
      ctx.scene.root.add(this.mesh);
    }
    ctx;
    ready;
    geometry = new BufferGeometry();
    positions = new BufferAttribute(new Float32Array(3 * maxVertices), 3).setUsage(DynamicDrawUsage);
    colors = new BufferAttribute(new Float32Array(3 * maxVertices), 3).setUsage(DynamicDrawUsage);
    strengths = new BufferAttribute(new Float32Array(maxVertices), 1).setUsage(DynamicDrawUsage);
    material = new MeshBasicNodeMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true
    });
    mesh = new Mesh(this.geometry, this.material);
    warning = { x: 0, z: 0, age: Infinity };
    prints = Array.from({ length: dustSlots }, () => ({ x: 0, z: 0, yaw: 0, age: Infinity, hit: false }));
    fallen = Array.from({ length: fallSlots }, () => ({ x: 0, z: 0, yaw: 0, age: Infinity, reach: 0, pending: false }));
    tally;
    passengerColor;
    pendingColor;
    right = new Vector3();
    up = new Vector3();
    screen = new Vector3();
    printIndex = 0;
    fallIndex = 0;
    count = 0;
    longFrame = false;
    start(x, z, age) {
      this.tally.reset();
      if (age >= stampedeTiming.windup) return;
      this.warning.x = x;
      this.warning.z = z;
      this.warning.age = Math.max(0, age);
      this.sound("stampedeRoar", x, z, age);
      this.draw();
    }
    step(x, z, yaw, hits, age, pendingHits = 0, kickSide = 0) {
      age = Math.max(0, age);
      this.tally.hit(x, z, hits, age);
      if (kickSide) this.sound("stampedeHit", x, z, age);
      else if (age < dustLife) {
        const print = this.prints[this.printIndex++ % this.prints.length];
        print.x = x;
        print.z = z;
        print.yaw = yaw;
        print.hit = hits > 0;
        print.age = age;
        this.sound(print.hit ? "stampedeHit" : "stampedeFoot", x, z, age);
      }
      if (age >= fallLife) return;
      for (let i = 0; i < Math.min(hits, fallSlots); i++) {
        const j = this.fallIndex++, slot = this.fallen[j % this.fallen.length];
        slot.x = x;
        slot.z = z;
        slot.age = age;
        slot.yaw = yaw + (kickSide || (j % 2 ? -1 : 1)) * (1.04 + j % 3 * 0.27);
        slot.pending = i < pendingHits;
        slot.reach = (kickSide ? 1.7 : 1.24) + j % 3 * 0.23;
      }
      this.draw();
    }
    update(dt) {
      this.tally.update(dt);
      this.longFrame = dt > 0.25;
      if (!this.mesh.visible) return;
      this.warning.age += dt;
      for (const print of this.prints) print.age += dt;
      for (const slot of this.fallen) slot.age += dt;
      this.draw();
    }
    sound(key, x, z, age) {
      if (age >= 0.14 || this.longFrame) return;
      this.screen.set(x, 0, z).project(this.ctx.scene.camera);
      this.ctx.audio.play(stampedeSounds[key], Math.max(-0.75, Math.min(0.75, this.screen.x * 0.65)), key);
    }
    draw() {
      this.count = 0;
      const camera = this.ctx.scene.camera;
      camera.updateWorldMatrix(true, false);
      this.right.setFromMatrixColumn(camera.matrixWorld, 0);
      this.up.setFromMatrixColumn(camera.matrixWorld, 1);
      const w = this.warning;
      if (w.age < stampedeTiming.windup) {
        const t = w.age / stampedeTiming.windup;
        this.ring(w.x, w.z, 1.15 + 1.28 * t, 0.15, amber, 0.95 * (1 - t * t), true);
        this.ring(w.x, w.z, 0.88 + 0.98 * t, 0.065, honey, 0.93 * (1 - t * t), true);
      }
      for (const print of this.prints) {
        if (print.age < dustLife) this.footprint(print.x, print.z, print.yaw, print.age / dustLife, print.hit);
      }
      for (const f of this.fallen) {
        if (f.age < fallLife) this.fall(f.x, f.z, f.yaw, f.age, f.reach, f.pending ? this.pendingColor : this.passengerColor);
      }
      this.geometry.setDrawRange(0, this.count);
      this.mesh.visible = this.count > 0;
      if (!this.count) return;
      for (const attribute of [this.positions, this.colors, this.strengths]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, this.count * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
    vertex(x, y, z, color, alpha, shade = 1) {
      this.positions.setXYZ(this.count, x, y, z);
      this.colors.setXYZ(this.count, color.r * shade, color.g * shade, color.b * shade);
      this.strengths.setX(this.count++, alpha);
    }
    face(x, y, z, u, v, color, alpha) {
      const r = this.right, a = this.up;
      this.vertex(x + r.x * u + a.x * v, y + r.y * u + a.y * v, z + r.z * u + a.z * v, color, alpha);
    }
    ring(x, z, radius, width, color, alpha, broken) {
      const inner = radius - width;
      for (let i = 0; i < 24; i++) {
        if (broken && i % 6 === 5) continue;
        const [ax, az] = circle2[i], [bx, bz] = circle2[i + 1];
        this.vertex(x + ax * inner, 0.055, z + az * inner, color, alpha);
        this.vertex(x + ax * radius, 0.055, z + az * radius, color, alpha);
        this.vertex(x + bx * radius, 0.055, z + bz * radius, color, alpha);
        this.vertex(x + bx * radius, 0.055, z + bz * radius, color, alpha);
        this.vertex(x + bx * inner, 0.055, z + bz * inner, color, alpha);
        this.vertex(x + ax * inner, 0.055, z + az * inner, color, alpha);
      }
    }
    footprint(x, z, yaw, t, hit) {
      const spread = 1 - (1 - t) ** 2, alpha = 1 - t * t;
      if (hit) this.ring(x, z, 0.26 + spread * 0.9, 0.1, amber, alpha * 0.85, false);
      for (let i = 0; i < 5; i++) {
        const a = yaw + Math.PI + (i - 2) * 0.68, distance = 0.15 + spread * (0.62 + i % 2 * 0.26);
        const px = x + Math.sin(a) * distance, pz = z + Math.cos(a) * distance;
        const r = (0.12 + spread * 0.14) * (i % 2 ? 0.82 : 1), y = r * 0.6 + spread * (0.35 + i % 2 * 0.12);
        for (let j = 0; j < 8; j++) {
          const [ax, ay] = circle2[j * 3], [bx, by] = circle2[(j + 1) * 3];
          this.face(px, y, pz, 0, 0, clayDust, alpha * 0.86);
          this.face(px, y, pz, ax * r, ay * r * 0.8, ay > 0 ? dustLight : ochre2, alpha * 0.68);
          this.face(px, y, pz, bx * r, by * r * 0.8, by > 0 ? dustLight : ochre2, alpha * 0.68);
        }
        if (!hit || t >= 0.64) continue;
        const [ux, uy] = circle2[(i * 5 + 1) % 24], base = 0.25 + 0.6 * spread, tip = base + 0.4 * (1 - t / 0.64);
        this.face(x, 0.47, z, ux * base - uy * 0.052, uy * base + ux * 0.052, honey, alpha);
        this.face(x, 0.47, z, ux * tip, uy * tip, dustLight, alpha);
        this.face(x, 0.47, z, ux * base + uy * 0.052, uy * base - ux * 0.052, amber, alpha);
      }
    }
    fall(x, z, yaw, age, reach, paint) {
      const u = saturate(age / 0.55), slide = saturate((age - 0.55) / 0.17);
      const tilt = Math.PI * 0.51 * u + 0.17 * Math.sin(Math.PI * slide);
      const sin = Math.sin(yaw), cos = Math.cos(yaw), st = Math.sin(tilt), ct = Math.cos(tilt);
      const travel = reach * (1 - (1 - u) ** 2) + 0.25 * slide;
      const y = 0.48 * (1 - u) + 0.225 * u + 3.3 * u * (1 - u) + 0.1 * Math.sin(Math.PI * slide);
      const alpha = saturate((fallLife - age) / 0.19);
      x += sin * travel;
      z += cos * travel;
      for (let i = 0; i < passenger.length; i += 4) {
        const px = passenger[i], py = passenger[i + 1], pz = passenger[i + 2], forward = py * st + pz * ct;
        this.vertex(
          x + px * cos + forward * sin,
          y + py * ct - pz * st,
          z - px * sin + forward * cos,
          paint,
          alpha,
          passenger[i + 3]
        );
      }
    }
    clear() {
      this.tally.reset();
      this.warning.age = Infinity;
      for (const p of this.prints) p.age = Infinity;
      for (const f of this.fallen) f.age = Infinity;
      this.geometry.setDrawRange(0, 0);
      this.mesh.visible = false;
      this.longFrame = false;
    }
    dispose() {
      this.tally.dispose();
      this.mesh.removeFromParent();
      this.geometry.dispose();
      this.material.dispose();
    }
  };

  // src/lte/eventClass/dinosaur-breakout/AirbornePassenger.ts
  var AirbornePassenger = class {
    mesh;
    tilt;
    gait;
    pivot;
    headRadius;
    headVertex;
    size = TSL.uniform(1);
    point = new Vector3();
    constructor(scene) {
      let source;
      scene.root.parent?.traverse((node) => {
        if (node instanceof Mesh && node.material instanceof MeshBasicNodeMaterial && node.geometry.hasAttribute("personTilt") && node.geometry.hasAttribute("headCorner") && node.geometry.hasAttribute("limbJoint") && node.geometry.isInstancedBufferGeometry) source = node;
      });
      if (!source) throw Error("Dinosaur Breakout requires the airborne crowd walker");
      const geometry = new BufferGeometry();
      geometry.setIndex(source.geometry.index.clone());
      for (const name of ["position", "normal", "color", "limbJoint", "headCorner"])
        geometry.setAttribute(name, source.geometry.getAttribute(name).clone());
      const { position, headCorner, limbJoint } = geometry.attributes;
      let headVertex = 0, torsoTop = -Infinity;
      for (let i = 0; i < position.count; i++) {
        if (headCorner.getZ(i)) headVertex = i;
        else if (!limbJoint.getY(i)) torsoTop = Math.max(torsoTop, position.getY(i));
      }
      this.headVertex = headVertex;
      const headCenter = position.getY(headVertex);
      this.headRadius = headCenter - (torsoTop - 0.042);
      this.pivot = (headCenter + this.headRadius) / 2;
      const placement = new Float32BufferAttribute(new Float32Array(position.count * 4), 4);
      for (let i = 0; i < position.count; i++) placement.setZ(i, -this.pivot);
      this.gait = new Float32BufferAttribute(new Float32Array(position.count * 3), 3);
      this.tilt = new Float32BufferAttribute(new Float32Array(position.count * 4), 4);
      geometry.setAttribute("personPlacement", placement);
      geometry.setAttribute("personGait", this.gait);
      geometry.setAttribute("personTilt", this.tilt);
      const material = source.material.clone();
      const planeDepth = TSL.viewZToOrthographicDepth(TSL.positionView.z, TSL.cameraNear, TSL.cameraFar);
      material.depthNode = planeDepth.add(source.material.depthNode.sub(planeDepth).mul(this.size));
      this.mesh = new Mesh(geometry, material);
      this.mesh.name = "Tossed passenger";
      this.mesh.visible = false;
      this.mesh.frustumCulled = false;
      scene.root.add(this.mesh);
    }
    pose(rotation, phase, flail, spread) {
      this.size.value = this.mesh.scale.x;
      for (let i = 0; i < this.gait.count; i++) {
        this.gait.setXYZ(i, phase, flail, spread);
        this.tilt.setXYZW(i, rotation.x, rotation.y, rotation.z, rotation.w);
      }
      this.gait.needsUpdate = this.tilt.needsUpdate = true;
    }
    /** At touchdown the limbs have settled. Include the round head beyond its four coincident billboard vertices. */
    floorContact(rotation, clearance, landed) {
      const vertices = this.mesh.geometry.attributes.position;
      let low = Infinity;
      for (let i = 0; i < vertices.count; i++) {
        this.point.fromBufferAttribute(vertices, i).y -= this.pivot;
        this.point.applyQuaternion(rotation);
        low = Math.min(low, this.point.y - (i === this.headVertex ? this.headRadius : 0));
      }
      const bottom = this.mesh.position.y + low * this.mesh.scale.y;
      if (landed || bottom < 0.012) this.mesh.position.y += 0.012 + clearance - bottom;
    }
  };

  // src/lte/eventClass/dinosaur-breakout/ThrownPassenger.ts
  var mouthHold = 0.54;
  var kickToCatch = 1.18;
  var lensFlight = 0.82;
  var lensStick = 0.53;
  var lensSlide = 0.87;
  var hopSeconds = 0.3;
  var settleSeconds = 0.5;
  var dazedSeconds = 0.1;
  var popSeconds = 0.2;
  var landSeconds = settleSeconds + dazedSeconds + popSeconds;
  var hang = 0.45;
  var white = new Color(1, 1, 1);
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
  var arch = (n) => {
    const t = clamp(n);
    return 4 * t * (1 - t);
  };
  var jelly = (t) => t < 0 ? 0 : Math.exp(-13 * t) * Math.cos(27 * t);
  var ThrownPassenger = class {
    constructor(ctx, mouthPosition) {
      this.ctx = ctx;
      this.mouthPosition = mouthPosition;
      this.walker = new AirbornePassenger(ctx.scene);
      this.root = this.walker.mesh;
    }
    ctx;
    mouthPosition;
    walker;
    root;
    heading = new Group();
    body = new Group();
    tilt = this.body.quaternion.clone();
    base = new Color();
    start = new Vector3();
    release = new Vector3();
    socket = new Vector3();
    lens = new Vector3();
    // A small camera bump when the rider hits the glass.
    shake = new Vector3();
    shaken = new Vector3();
    shook = false;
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
      this.side = Math.sin(x * 2.1 + z + yaw) < 0 ? -1 : 1;
      this.towardCamera = towardCamera;
      this.base.set(pending ? this.ctx.skin.scene.sleepingHumanColor ?? "#a61927" : this.ctx.skin.scene.humanColor ?? "#424242");
      this.root.material.color.copy(this.base);
      this.age = Math.max(0, age);
      this.released = this.catchSampled = false;
      this.root.visible = true;
      this.update(0);
    }
    update(dt) {
      this.settleShake();
      if (!this.root.visible) return;
      const before = this.age;
      this.age += dt;
      const catchTime = this.combo ? kickToCatch : 0;
      const launchTime = this.kind === "bite" || this.combo ? catchTime + mouthHold : 0;
      const flight = this.towardCamera ? lensFlight : this.kind === "bite" || this.combo ? 1.32 : 1.12;
      const air = this.age - launchTime, after = air - flight;
      this.root.material.color.copy(this.base);
      if (!this.towardCamera) this.root.material.color.lerp(white, this.glow(air, launchTime > 0));
      if (after >= (this.towardCamera ? lensStick + lensSlide : landSeconds)) {
        this.clear();
        return;
      }
      this.root.scale.setScalar(1);
      this.heading.rotation.set(0, this.yaw, 0);
      if (air < 0) {
        const popping = this.age < catchTime;
        if ((!popping || !this.catchSampled) && this.mouthPosition(this.socket, popping ? 0.64 : void 0)) {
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
        this.pose(1, 0);
        return;
      }
      if (!this.released) {
        if (launchTime && this.mouthPosition(this.socket, 1.18)) this.release.copy(this.socket);
        this.released = true;
      }
      const u = clamp(air / flight);
      const caughtRoll = launchTime ? this.side * 1.17 : 0;
      if (this.towardCamera) {
        if (after >= 0) this.bump(after);
        this.lensPose(u, after, caughtRoll);
        if (dt > 0 && dt <= 0.25 && before < launchTime + flight && this.age >= launchTime + flight)
          this.ctx.audio.play(lensThwap, this.side * 0.14, "lensThwap");
      } else {
        const distance = launchTime ? 5.2 : 4.3, peak = launchTime ? 2.5 : 2.1, height = this.release.y;
        const s = u + hang * Math.sin(2 * Math.PI * u) / (2 * Math.PI);
        const t = Math.max(0, after), settle = clamp(t / settleSeconds), slide = 1 - (1 - settle) ** 2;
        const pop = clamp((t - settleSeconds - dazedSeconds) / popSeconds);
        const forward = distance * s + 0.6 * slide;
        const aside = this.side * (0.76 * s + 0.15 * slide);
        const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
        this.root.position.set(
          this.release.x + forward * sin + aside * cos,
          (1 - s) * height + 4 * peak * s * (1 - s),
          this.release.z + forward * cos - aside * sin
        );
        const top = Math.sin(Math.PI * s) ** 2;
        if (after < 0) this.root.scale.setScalar(1 + 0.14 * top);
        else this.root.scale.setScalar(pop < 0.3 ? 1 + 0.22 * ease3(pop / 0.3) : 1.22 * (1 - ((pop - 0.3) / 0.7) ** 2));
        const dazed = t > settleSeconds ? 0.1 * Math.sin((t - settleSeconds) * 22) * (1 - pop) : 0;
        this.body.rotation.set(
          2 * Math.PI * s + 0.7 * slide,
          0,
          caughtRoll * (1 - s) + this.side * (2.5 * Math.PI * s + 0.45 * slide) + dazed
        );
        const brace = 1 - ease3((u - 0.5) / 0.25);
        this.pose(brace * (1 - 0.75 * top), brace * top);
        const hop = after < 0 ? 0 : t < hopSeconds ? 0.42 * arch(t / hopSeconds) : 0.12 * arch((t - hopSeconds) / (settleSeconds - hopSeconds));
        if (u > 0.75) this.walker.floorContact(this.tilt, hop, after >= 0);
      }
    }
    /** How far toward white: a short, soft blink on the hit and another as a bitten rider is let go. */
    glow(air, released) {
      const blink = (t) => t < 0 ? 0 : 0.55 * (1 - ease3(t / 0.12));
      return Math.max(blink(this.age), released ? blink(air) : 0);
    }
    pose(flail, spread) {
      this.tilt.copy(this.heading.quaternion).multiply(this.body.quaternion);
      this.walker.pose(this.tilt, this.age * 14, flail, spread);
    }
    /** On the lens the rider spreads its limbs in camera space. It has no HUD hit target. */
    lensPose(u, after, caughtRoll) {
      const camera = this.ctx.scene.camera;
      camera.updateWorldMatrix(true, false);
      const projection = camera.projectionMatrix.elements;
      const width = 2 / projection[0], height = 2 / projection[5];
      const size = Math.min(width * 0.4, height * 0.4);
      const slide = clamp((after - lensStick) / lensSlide);
      const creep = ease3(slide / 0.45), drop = clamp((slide - 0.45) / 0.55);
      const nx = this.side * (0.14 + 0.03 * creep + 0.1 * drop), ny = 0.1 - 0.09 * creep - 1.9 * drop * drop;
      this.lens.set(
        (nx - projection[12]) / projection[0],
        (ny - projection[13]) / projection[5],
        -camera.near - size * 0.49 - 0.6
      ).applyMatrix4(camera.matrixWorld);
      const approach = u * u;
      this.root.position.lerpVectors(this.release, this.lens, approach);
      this.root.position.y += 5.4 * u * (1 - u);
      this.heading.quaternion.slerp(camera.quaternion, ease3(u));
      const scale = 1 + (size - 1) * approach * approach;
      const flatten = ease3((u - 0.84) / 0.16);
      this.root.scale.setScalar(scale * (1 + 0.065 * jelly(after)));
      const spin = 1 - (1 - clamp(u / 0.78)) ** 2;
      this.body.rotation.set(2 * Math.PI * spin, 0, caughtRoll * (1 - spin) + this.side * ((2 * Math.PI + 0.16) * spin + 0.22 * creep + 1.7 * drop * drop));
      const energy = after < 0 ? (1 - flatten) * (1 - ease3((u - 0.55) / 0.25)) : 0.6 * drop;
      this.pose(energy, ease3((u - 0.48) / 0.4) * (1 - 0.5 * drop));
    }
    /** A short, decaying vertical bump with a touch of sideways kick toward the throw. */
    bump(after) {
      if (after >= 0.32) return;
      const camera = this.ctx.scene.camera;
      camera.updateWorldMatrix(true, false);
      const height = 2 / camera.projectionMatrix.elements[5];
      const amount = -0.012 * height * Math.exp(-after * 13) * Math.cos(after * 2 * Math.PI * 7);
      const e = camera.matrixWorld.elements;
      this.shake.set(e[4] + 0.35 * this.side * e[0], e[5] + 0.35 * this.side * e[1], e[6] + 0.35 * this.side * e[2]).multiplyScalar(amount);
      camera.position.add(this.shake);
      camera.updateMatrixWorld();
      this.shaken.copy(camera.position);
      this.shook = true;
    }
    /** Remove last frame's bump, unless the host has already re-framed the camera since. */
    settleShake() {
      if (!this.shook) return;
      const camera = this.ctx.scene.camera;
      if (camera.position.equals(this.shaken)) {
        camera.position.sub(this.shake);
        camera.updateMatrixWorld();
      }
      this.shook = false;
    }
    clear() {
      this.settleShake();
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
    if ("screenThrows" in value && typeof value.screenThrows !== "boolean")
      throw Error("screenThrows must be a boolean");
  }
  function createEvent(ctx) {
    const config = ctx.skin.behaviorConfig;
    validateConfig(config);
    const allowScreenThrows = config.screenThrows !== false;
    const art = createDinosaurArt(ctx);
    const impacts = new DinosaurImpact(ctx);
    const stampede = new StampedeEffects(ctx);
    const stations = new RangerStations(ctx);
    const rider = new ThrownPassenger(ctx, art.mouthPosition);
    let contact;
    const queueRider = (...args) => {
      contact = args;
    };
    const encounter = new DinosaurEncounter(ctx, (x, z, yaw, mode, seconds, transported) => {
      art.pose(x, z, yaw, mode, seconds, transported);
      if (mode === "caged") {
        rider.clear();
        stampede.clear();
        impacts.mesh.visible = false;
        contact = void 0;
      }
    }, config.cageSeconds, (...args) => {
      const [kind, x, z, age] = args;
      impacts.show(kind, x, z, age);
      queueRider(...args);
    }, stampede, stations.streets);
    function showRider() {
      if (!contact) return;
      const [kind, x, z, age, yaw, pending, towardCamera, kickCatch] = contact;
      rider.show(kind, x, z, yaw, pending, towardCamera && allowScreenThrows, age, kickCatch);
      contact = void 0;
    }
    let ready = false;
    return {
      audioPreviews: { ...impactSounds, ...stampedeSounds, lensThwap },
      ready: Promise.all([art.ready, stations.ready, stampede.ready]).then(() => {
        ready = true;
        showRider();
      }),
      onStart: () => encounter.resume(),
      onResume: () => encounter.resume(queueRider),
      update(dt) {
        if (!ready) return;
        stations.update();
        impacts.update(dt);
        stampede.update(dt);
        encounter.update(dt);
        if (contact) showRider();
        else rider.update(dt);
      },
      onEnd() {
        encounter.end();
        rider.clear();
        stampede.clear();
        impacts.mesh.visible = false;
      },
      dispose() {
        rider.dispose();
        stations.dispose();
        impacts.dispose();
        stampede.dispose();
        art.dispose();
      }
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior;
}
export function bind(host) { return packageExports(host).createEvent; }