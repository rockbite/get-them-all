import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  AnimationMixer, Box3, BufferGeometry, Float32BufferAttribute, Frustum, Group, Matrix4,
  Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, TSL, Vector3,
  type AnimationAction, type MeshPhysicalMaterial, type Node, type Object3D, type Quaternion, type SkinnedMesh,
} from 'three/webgpu';
import type { EventClassContext } from '../EventClass';
import { stampedeTiming } from './DinosaurStampede';
import { TransportCage, cageLanding } from './TransportCage';

import { createRecoveryRig, recovery } from './DinosaurRecovery';

// The dinosaur only bites, so the model needs no Kick clip.
type Mode = 'walk' | 'bite' | 'caged' | 'escape' | 'rage';
const clipNames = { walk: 'Walk', bite: 'Bite', caged: 'Idle', escape: 'Escape', rage: 'Walk' };
const biteCatch = .64, biteRelease = 1.18;

function footprint(enclosed: boolean) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  function patch(x: number, z: number, halfWidth: number, halfLength: number) {
    const first = positions.length / 3;
    positions.push(x-halfWidth,0,z-halfLength, x-halfWidth,0,z+halfLength,
      x+halfWidth,0,z+halfLength, x+halfWidth,0,z-halfLength);
    uvs.push(0,0, 0,1, 1,1, 1,0);
    indices.push(first,first+1,first+2, first,first+2,first+3);
  }
  patch(0, .117, .75, 2.1);
  if (enclosed) for (const side of [-1, 1]) {
    patch(side * .7566, .117, .2223, 2.79);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

function contactShadow(output: Node, geometry: BufferGeometry) {
  // The package scene exposes clay for opaque solids. This soft footprint uses a translucent shader.
  const material = new MeshBasicNodeMaterial({ color: 0x584635, transparent: true, depthWrite: false });
  material.opacityNode = TSL.uv().sub(.5).length().smoothstep(.08, .5).oneMinus().mul(.19);
  material.outputNode = output;
  const shadow = new Mesh(geometry, material);
  shadow.position.y = .018;
  shadow.renderOrder = 1;
  return shadow;
}

function releaseModel(file: GLTF) {
  file.scene.removeFromParent();
  file.scene.traverse(node => {
    const mesh = node as SkinnedMesh<BufferGeometry, MeshPhysicalMaterial | MeshPhysicalNodeMaterial>;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    mesh.skeleton?.dispose();
    for (const texture of [mesh.material.map, mesh.material.normalMap]) {
      if (!texture) continue;
      texture.dispose();
      if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
    }
    mesh.material.dispose();
  });
}

export function createDinosaurArt(ctx: EventClassContext) {
  const actor = new Group(), carriedBody = new Group();
  const { pad, sling, placePad, placeSling } = createRecoveryRig(ctx.scene);
  actor.add(carriedBody);
  const bodyShadow = footprint(false), crateShadow = footprint(true);
  const shadow = contactShadow(ctx.scene.output, bodyShadow);
  actor.add(shadow);
  const frustum = new Frustum(), bounds = new Box3(), viewProjection = new Matrix4();
  const loader = new GLTFLoader(), files: GLTF[] = [];
  const actions = new Map<Mode, AnimationAction>();
  const catchGrip = new Vector3(), releaseGrip = new Vector3();
  const chargeBones: { bone: Object3D; sampled: Quaternion }[] = [];
  let chargeApplied = false;
  let grip: Object3D | undefined;
  let cage: TransportCage | undefined;
  let mixer: AnimationMixer | undefined, active: AnimationAction | undefined;
  let disposed = false, transported = false, mode: Mode = 'walk', seconds = 0;

  function sampleMotion(next: Mode, elapsed: number) {
    // Restore the mixer's sampled values even if Three skips an unchanged track on this frame.
    if (chargeApplied) {
      for (const { bone, sampled } of chargeBones) bone.quaternion.copy(sampled);
      chargeApplied = false;
    }
    const action = actions.get(next)!;
    if (action !== active) {
      active?.stop();
      active = action.reset().play();
      active.paused = true;
    }
    const length = action.getClip().duration;
    const runSteps = Math.max(0, elapsed - stampedeTiming.windup) / stampedeTiming.step;
    if (next === 'rage') action.time = (runSteps % 2) * length / 2;
    else action.time = next === 'walk' || next === 'caged' ? elapsed % length : Math.max(0, Math.min(length, elapsed));
    mixer!.update(0);
    if (next === 'rage') {
      const warning = Math.min(1, Math.max(0, elapsed / stampedeTiming.windup));
      const roar = Math.sin(warning * Math.PI) ** 2;
      const lean = warning * warning * (3 - 2 * warning);
      const bounce = (1 - Math.cos(runSteps * Math.PI * 2)) * .5;
      for (const { bone, sampled } of chargeBones) {
        sampled.copy(bone.quaternion);
        let pitch = 0;
        switch (bone.name) {
          case 'Spine': pitch = .12 * lean - .14 * roar; break;
          case 'Neck': pitch = (.24 - .11 * bounce) * lean - .31 * roar; break;
          case 'Head': pitch = (.045 + .04 * bounce) * lean - .13 * roar; break;
          case 'Jaw': pitch = .06 * lean + .40 * roar; break;
          default: pitch = .30 * lean - .10 * roar; // Both little forearms fold back in the charge.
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
    // Include the tail and the opened gate when the enclosure tips over.
    bounds.min.set(x - 9, 0, z - 9);
    bounds.max.set(x + 9, 8, z + 9);
    const camera = ctx.scene.camera;
    camera.updateWorldMatrix(true, false);
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem, camera.reversedDepth);
    actor.visible = frustum.intersectsBox(bounds);
    const delivery = mode === 'caged' && transported;
    const cageAge = delivery ? seconds - recovery.crateDrop : seconds;
    const lift = delivery && cageAge < 0 ? recovery.lift(seconds) : 0;
    carriedBody.position.y = lift;
    sling.visible = actor.visible && delivery && cageAge < 0;
    if (sling.visible) placeSling(x, lift, z, yaw, seconds);
    cage.root.visible = actor.visible && ((mode === 'caged' && cageAge >= 0) || mode === 'escape');
    if (!actor.visible && mode !== 'bite') return;
    const skidsOnGround = (mode === 'caged' && cageAge >= cageLanding) || (mode === 'escape' && seconds < .45);
    shadow.geometry = skidsOnGround ? crateShadow : bodyShadow;

    shadow.scale.setScalar(1 - .08 * lift);
    sampleMotion(mode, seconds);

    if (cage.root.visible) cage.pose(x, z, yaw, mode === 'escape', cageAge);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    actor.removeFromParent();
    pad.visible = sling.visible = false;
    if (cage) cage.root.visible = false; // Leave the batched parts attached until the host releases their geometry.
    mixer?.stopAllAction();
    if (mixer) mixer.uncacheRoot(mixer.getRoot());
    actions.clear();
    chargeBones.length = 0;
    grip = undefined;
    mixer = undefined;
    for (const file of files) releaseModel(file);
    files.length = 0;
    bodyShadow.dispose();
    crateShadow.dispose();
    shadow.material.dispose();
  }

  async function load(key: string) {
    const file = await loader.parseAsync(new Uint8Array(ctx.asset(key)).buffer, '');
    if (disposed) releaseModel(file);
    else files.push(file);
    return file;
  }

  const ready = Promise.all([load('allosaurus'), load('cage')]).then(([dinosaur, enclosure]) => {
    if (disposed) return;
    const body = dinosaur.scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh<BufferGeometry, MeshPhysicalMaterial | MeshPhysicalNodeMaterial>;
    const paint = body?.material;
    if (!paint?.map || !paint.normalMap) throw Error('Dinosaur Breakout requires the painted Allosaurus and its clay normals');
    // Three's node shader derives missing tangents from the first UV set. Put the normal bake there
    // and route the separate color atlas to the second set, preserving both authored mappings.
    const paintUvs = body.geometry.getAttribute('uv'), normalUvs = body.geometry.getAttribute('uv1');
    if (!paintUvs || !normalUvs) throw Error('Missing Allosaurus texture coordinates');
    body.geometry.setAttribute('uv', normalUvs);
    body.geometry.setAttribute('uv1', paintUvs);
    paint.map.channel = 1;
    paint.normalMap.channel = 0;
    const skin = new MeshPhysicalNodeMaterial({
      color: paint.color, map: paint.map, vertexColors: paint.vertexColors,
      normalMap: paint.normalMap, normalScale: paint.normalScale,
      roughness: paint.roughness, metalness: paint.metalness,
      side: paint.side, specularIntensity: paint.specularIntensity, specularColor: paint.specularColor,
    });
    skin.outputNode = ctx.scene.output;
    paint.dispose();
    body.material = skin;
    body.frustumCulled = false; // showPose gates both the full animated bounds and clip evaluation.
    carriedBody.add(dinosaur.scene);
    mixer = new AnimationMixer(dinosaur.scene);
    for (const mode of Object.keys(clipNames) as Mode[]) {
      const clip = dinosaur.animations.find(clip => clip.name === clipNames[mode]);
      if (!clip) throw Error('Missing dinosaur animation ' + clipNames[mode]);
      actions.set(mode, mixer.clipAction(clip));
    }
    for (const name of ['Spine', 'Neck', 'Head', 'Jaw', 'ArmL', 'ArmR']) {
      const bone = dinosaur.scene.getObjectByName(name);
      if (!bone) throw Error('Missing Allosaurus charge joint ' + name);
      chargeBones.push({ bone, sampled: bone.quaternion.clone() });
    }
    grip = dinosaur.scene.getObjectByName('MouthGrip');
    if (!grip) throw Error('Missing Allosaurus jaw grip socket');
    sampleMotion('bite', biteCatch);
    actor.worldToLocal(grip.getWorldPosition(catchGrip));
    sampleMotion('bite', biteRelease);
    actor.worldToLocal(grip.getWorldPosition(releaseGrip));
    cage = new TransportCage(ctx.scene, enclosure);
    ctx.scene.root.add(actor);
    showPose();
  }).catch(error => { dispose(); throw error; });

  return {
    ready,
    mouthPosition(out: Vector3, biteSeconds?: number) {
      if (!grip || disposed) return false;
      if (biteSeconds === biteCatch || biteSeconds === biteRelease) {
        actor.localToWorld(out.copy(biteSeconds === biteCatch ? catchGrip : releaseGrip));
      } else if (biteSeconds !== undefined) {
        sampleMotion('bite', biteSeconds);
        grip.getWorldPosition(out);
        sampleMotion(mode, seconds);
      } else {
        if (!actor.visible && mode !== 'bite') sampleMotion(mode, seconds);
        grip.getWorldPosition(out);
      }
      return true;
    },
    pose(x: number, z: number, yaw: number, next: Mode, elapsed: number, delivery = false) {
      transported = delivery;
      actor.position.set(x, 0, z);
      actor.rotation.y = yaw;
      mode = next;
      seconds = elapsed;
      showPose();
    },
    dispose,
  };
}
