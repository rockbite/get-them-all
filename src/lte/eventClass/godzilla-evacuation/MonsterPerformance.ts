import {
  AnimationMixer,
  Box3,
  Frustum,
  Bone,
  Float32BufferAttribute,
  Group,
  LoopOnce,
  Matrix4,
  MeshPhysicalNodeMaterial,
  MeshStandardMaterial,
  SkinnedMesh,
  TSL,
  Vector3,
  type AnimationAction,
  type Camera,
  type Raycaster,
  type Node,
  type Object3D,
} from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BreathEffects, breathDamageRadius, ease, impactTime, plateCharge } from './BreathEffects';
const temporary = new Matrix4();
interface Crest {
  bone: Bone;
  rest: Vector3[];
  current: Vector3[];
}

/** One skinned mesh. Sample the same time for bones, morph, dorsal illumination and impact. */
export class MonsterPerformance {
  readonly root = new Group();
  readonly mesh: SkinnedMesh;
  readonly material: MeshPhysicalNodeMaterial;
  readonly fx: BreathEffects;
  readonly mixer: AnimationMixer;
  readonly walk: AnimationAction;
  readonly breath: AnimationAction;
  readonly walkLength: number;
  readonly breathLength: number;
  readonly mouthIndex: number;
  readonly groundHit = new Vector3();
  readonly muzzle = new Vector3();
  private readonly aim = new Vector3();
  private readonly frustum = new Frustum();
  private readonly worldBounds = new Box3();
  private readonly bodyBounds = new Box3();
  private readonly breathBounds = new Box3();
  private readonly rimIndices: number[];
  private readonly rim: Vector3[];
  private readonly localImpactStart = new Vector3();
  private readonly liveHit = new Vector3();
  private readonly viewDirection = new Vector3();
  private readonly local = new Matrix4();
  private readonly crests: Crest[];
  private readonly neck: Bone;
  private readonly animatedNeck = this.root.quaternion.clone();
  private readonly liftRotation = this.root.quaternion.clone();
  private readonly liftAxis = new Vector3();
  private lifted = false;
  private readonly port: Bone;
  private readonly forward: Bone;
  private readonly chargeTime = TSL.uniform(-1);
  private readonly originalMap;
  private readonly bakedNormals;
  constructor(file: GLTF, output: Node) {
    const model = file.scene.getObjectByProperty('isSkinnedMesh', true);
    if (
      !(model instanceof SkinnedMesh) ||
      !(model.material instanceof MeshStandardMaterial) ||
      !model.material.map
    )
      throw Error('Expected the painted monster skin.');
    this.mesh = model;
    this.rimIndices = model.userData.mouthRim;
    if (this.rimIndices?.length !== 24) throw Error('Missing animated mouth rim');
    this.rim = this.rimIndices.map(() => new Vector3());
    this.originalMap = model.material.map;
    this.bakedNormals = model.material.normalMap;
    this.mouthIndex = model.morphTargetDictionary!['Round mouth'];
    this.material = new MeshPhysicalNodeMaterial({
      vertexColors: true,
      roughness: model.material.roughness,
      specularIntensity: 0.48,
      map: this.originalMap,
      normalMap: this.bakedNormals,
      normalScale: model.material.normalScale.clone(),
    });
    const index = model.skeleton.bones.map((b) => b.name);
    const skeleton = model.skeleton;
    const rig =
      file.scene.getObjectByName('Monster_rig') ?? file.scene.children.find((o) => o.userData.crestOutlines);
    const outlines: { bone: string; points: number[][] }[] = JSON.parse(rig!.userData.crestOutlines);
    const phase = new Float32Array(model.geometry.attributes.position.count).fill(3);
    this.crests = outlines.map((plate, i) => {
      const k = index.indexOf(plate.bone),
        bone = skeleton.bones[k];
      const rest = plate.points.map((p) =>
        new Vector3(...(p as [number, number, number])).applyMatrix4(skeleton.boneInverses[k]),
      );
      const owner = model.geometry.attributes.skinIndex;
      for (let v = 0; v < owner.count; v++) if (owner.getX(v) === k) phase[v] = i / (outlines.length - 1);
      return { bone, rest, current: rest.map(() => new Vector3()) };
    });
    model.geometry.setAttribute('crestPhase', new Float32BufferAttribute(phase, 1));
    const painted = TSL.attribute('color', 'vec3'),
      order = TSL.attribute('crestPhase', 'float');
    const start = order.mul(1.95).add(0.22);
    const energy = TSL.smoothstep(start, start.add(0.28), this.chargeTime).mul(
      TSL.float(1).sub(TSL.smoothstep(4.4, 5.4, this.chargeTime)),
    );
    const rim = painted.b.sub(painted.r).smoothstep(0.12, 0.5);
    this.material.emissiveNode = TSL.vec3(0.05, 0.48, 1)
      .mul(rim.mul(1.1).add(energy.mul(0.54)))
      .mul(order.lessThanEqual(1).toFloat());
    this.material.outputNode = output;
    model.material.dispose();
    model.material = this.material;
    this.root.add(file.scene);
    this.root.updateMatrixWorld(true);
    this.neck = skeleton.bones[index.indexOf('Neck')];
    this.port = skeleton.bones[index.indexOf('Muzzle')];
    this.forward = skeleton.bones[index.indexOf('BeamAxis')];
    this.mixer = new AnimationMixer(file.scene);
    const walk = file.animations.find((a) => a.name === 'Heavy walk')!,
      breath = file.animations.find((a) => a.name === 'Atomic breath')!;
    this.walkLength = walk.duration;
    this.breathLength = breath.duration;
    this.walk = this.mixer.clipAction(walk).setLoop(LoopOnce, 1).play();
    this.breath = this.mixer.clipAction(breath).setLoop(LoopOnce, 1).play();
    this.walk.paused = this.breath.paused = true;
    this.fx = new BreathEffects(
      output,
      this.crests.reduce((rows, crest) => rows + crest.rest.length + 1, 0),
    );
    this.root.add(this.fx.mesh);
    this.pose(0, impactTime, 1, 0);
    this.local.copy(this.root.matrixWorld).invert();
    this.aimAtGround();
    this.groundHit.copy(this.liveHit);
    model.geometry.computeBoundingBox();
    // Include the walk's tail sway and the dorsal halo around the rest-pose mesh.
    this.bodyBounds.copy(model.geometry.boundingBox!).expandByScalar(0.8);
    this.breathBounds.set(this.groundHit, this.groundHit).expandByScalar(2).union(this.bodyBounds);
    model.frustumCulled = false;
    this.pose(0, 0, 0, 0);
  }
  private pose(walkTime: number, breathTime: number, attackWeight: number, walkWeight: number) {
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
  private liftSnout(angle: number) {
    // Pitch around the horizontal axis across the muzzle, in the neck parent's space.
    const port = this.port.matrixWorld.elements, forward = this.forward.matrixWorld.elements;
    this.liftAxis.set(port[14] - forward[14], 0, forward[12] - port[12]).normalize();
    this.neck.parent!.getWorldQuaternion(this.liftRotation).invert();
    this.liftAxis.applyQuaternion(this.liftRotation);
    this.animatedNeck.copy(this.neck.quaternion);
    this.neck.quaternion.premultiply(this.liftRotation.setFromAxisAngle(this.liftAxis, angle));
    this.neck.updateWorldMatrix(false, true);
    this.lifted = true;
  }
  private aimAtGround() {
    this.mesh.updateMatrixWorld(true);
    temporary.multiplyMatrices(this.local, this.mesh.matrixWorld);
    this.muzzle.setFromMatrixPosition(this.port.matrixWorld).applyMatrix4(this.local);
    this.aim
      .setFromMatrixPosition(this.forward.matrixWorld)
      .applyMatrix4(this.local)
      .sub(this.muzzle)
      .normalize();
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
  sample(camera: Camera, walkTime: number, attack: number, walkWeight = 1, mouth = 0, target?: Vector3, snoutLift = 0, impactStart?: Vector3) {
    this.root.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    this.frustum.setFromProjectionMatrix(
      temporary.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    );
    this.worldBounds.copy(attack < 0 ? this.bodyBounds : this.breathBounds).applyMatrix4(this.root.matrixWorld);
    if (target && attack >= 0) this.worldBounds.expandByPoint(target);
    if (impactStart) this.worldBounds.expandByPoint(impactStart).expandByScalar(breathDamageRadius);
    const visible = this.root.visible && this.frustum.intersectsBox(this.worldBounds);
    this.mesh.visible = this.fx.mesh.visible = visible;
    if (!visible) return;
    const attackWeight = ease(0, .54, attack) * (1 - ease(this.breathLength - .5, this.breathLength, attack));
    this.pose(walkTime, Math.max(0, attack), attackWeight, (1 - attackWeight) * walkWeight);
    if (snoutLift > 0) this.liftSnout(snoutLift);
    if (attack < 0) this.mesh.morphTargetInfluences![this.mouthIndex] = mouth;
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
  hitTest(raycaster: Raycaster) {
    if (!this.mesh.visible || !raycaster.ray.intersectsBox(this.worldBounds)) return false;
    // The skinned silhouette and its bounding sphere move with the pose.
    this.mesh.computeBoundingSphere();
    return raycaster.intersectObject(this.mesh, false).length > 0;
  }
  bake(enabled: boolean) {
    this.material.map = enabled ? this.originalMap : null;
    this.material.normalMap = enabled ? this.bakedNormals : null;
    this.material.needsUpdate = true;
  }
  bonePosition(name: string, out: Vector3) {
    const b = this.mesh.skeleton.getBoneByName(name)!;
    return out.setFromMatrixPosition(b.matrixWorld).applyMatrix4(this.local);
  }
  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot() as Object3D);
    this.fx.dispose();
    this.material.dispose();
    for (const texture of [this.originalMap, this.bakedNormals]) {
      if (!texture) continue;
      texture.dispose();
      if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
    }
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
  }
}
