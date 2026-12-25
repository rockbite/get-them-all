// node build-velociraptor.mjs corrected.glb legacy.glb output.glb  (requires Python 3 + Pillow)
// Both inputs come from app/public/assets/models/velociraptor-animated.glb in the dino project.
// Use the current 27-joint model, and 'git show 716eaf43:<path>' for the previous authored gait.
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { AnimationMixer, Quaternion, Vector3 } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const [currentPath, legacyPath, outputPath] = process.argv.slice(2);
if (!outputPath) throw Error('Expected paths to the corrected model, legacy gait donor, and output GLB');
const [currentBytes, legacyBytes] = await Promise.all([readFile(currentPath), readFile(legacyPath)]);
// Rig measurement uses only skin weights, vertices and bones. Preserve the source image in the encoded output.
const loader = new GLTFLoader().register(() => ({name: 'rig_only', loadTexture: async () => null}));
const parse = bytes => loader.parseAsync(Uint8Array.from(bytes).buffer, '');
const [current, legacy] = await Promise.all([parse(currentBytes), parse(legacyBytes)]);

function bindPose(scene) {
  scene.updateMatrixWorld(true);
  const bones = new Map();
  scene.traverse(bone => {
    if (bone.isBone) bones.set(bone.name, {
      bone, orientation: bone.getWorldQuaternion(new Quaternion()), location: bone.getWorldPosition(new Vector3()),
      localOrientation: bone.quaternion.clone(), localPosition: bone.position.clone(),
    });
  });
  return bones;
}

const source = bindPose(legacy.scene), target = bindPose(current.scene);
const mesh = current.scene.getObjectByProperty('isSkinnedMesh', true);
const footVertices = [];
const {skinWeight, skinIndex} = mesh.geometry.attributes;
for (let i = 0; i < skinWeight.count; i++) {
  let primary = 0;
  for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i,j) > skinWeight.getComponent(i,primary)) primary = j;
  const bone = mesh.skeleton.bones[skinIndex.getComponent(i,primary)];
  if (bone.name === 'L_Foot' || bone.name === 'R_Foot') footVertices.push(i);
}
if (!footVertices.length) throw Error('Expected the corrected Velociraptor foot weights');

const mixer = new AnimationMixer(legacy.scene);
const donorClip = legacy.animations.find(clip => clip.name === 'Velociraptor_Walk');
if (!donorClip) throw Error('Missing the legacy Velociraptor_Walk clip');
const action = mixer.clipAction(donorClip).play();
action.paused = true;
const hip = target.get('Hip').bone, vertex = new Vector3();
function retarget(seconds) {
  action.time = seconds;
  mixer.update(0);
  legacy.scene.updateMatrixWorld(true);
  // The two rigs differ in parenting, joint axes and limb proportions. Transfer the
  // donor's world rotation *relative to its rest pose*, then recover target-local rotation.
  for (const [name, joint] of target) {
    const {bone} = joint, donor = source.get(name);
    bone.position.copy(joint.localPosition);
    if (donor && name !== 'BoneRoot') {
      const orientation = donor.bone.getWorldQuaternion(new Quaternion())
        .multiply(donor.orientation.clone().invert()).multiply(joint.orientation);
      bone.quaternion.copy(bone.parent.getWorldQuaternion(new Quaternion()).invert().multiply(orientation));
      if (bone === hip) {
        const p = donor.bone.getWorldPosition(new Vector3()).sub(donor.location).add(joint.location);
        hip.position.copy(hip.parent.worldToLocal(p));
      }
    } else bone.quaternion.copy(joint.localOrientation);
    bone.updateWorldMatrix(false, false);
  }
  current.scene.updateMatrixWorld(true);
  mesh.skeleton.update();
  let floor = Infinity;
  for (const i of footVertices) floor = Math.min(floor, mesh.localToWorld(mesh.getVertexPosition(i,vertex)).y);
  const p = hip.getWorldPosition(new Vector3());
  p.y += .003 - floor;
  hip.position.copy(hip.parent.worldToLocal(p));

  const frame = new Map();
  for (const [name,{bone}] of target) {
    frame.set(name, {rotation: bone.quaternion.toArray(), translation: bone.position.toArray()});
  }
  return frame;
}

// Original performance has a 28-frame stride followed by held duplicates. Loop just the moving portion.
const times = Array.from({length: 29}, (_, i) => i / 24);
const frames = times.slice(0,-1).map(retarget);
frames.push(frames[0]);

const jsonLength = currentBytes.readUInt32LE(12);
const doc = JSON.parse(currentBytes.subarray(20,20+jsonLength));
const sourceBuffer = currentBytes.subarray(28+jsonLength);
const pieces = [];
let offset = 0;
function append(bytes) {
  const start = offset, padding = (4-bytes.length%4)%4;
  pieces.push(bytes, Buffer.alloc(padding));
  offset += bytes.length+padding;
  return start;
}
// Keep the corrected model's UVs, skin, clips and sRGB atlas. Repack its embedded JPEG at mobile size.
for (const [index,view] of doc.bufferViews.entries()) {
  const from = view.byteOffset ?? 0;
  let bytes = sourceBuffer.subarray(from,from+view.byteLength);
  if (index === doc.images[0].bufferView) {
    const resize = [
      'import sys', 'from PIL import Image', 'im=Image.open(sys.stdin.buffer)',
      'im.thumbnail((1024,1024),Image.Resampling.LANCZOS)',
      'im.save(sys.stdout.buffer,"JPEG",quality=88,optimize=True)',
    ].join('\n');
    bytes = execFileSync('python3',['-c',resize],{input: bytes, maxBuffer: 8*1024*1024});
  }
  view.byteOffset = append(bytes);
  view.byteLength = bytes.length;
}

function accessor(values,type) {
  const bytes = Buffer.from(new Float32Array(values.flat()).buffer);
  const bufferView = doc.bufferViews.length;
  doc.bufferViews.push({buffer:0,byteOffset:append(bytes),byteLength:bytes.length});
  const entry = {bufferView,componentType:5126,count:values.length,type};
  if (type === 'SCALAR') {
    entry.min = [Math.fround(values[0])];
    entry.max = [Math.fround(values.at(-1))];
  }
  return doc.accessors.push(entry)-1;
}

const input = accessor(times,'SCALAR');
const walk = {name: 'RaptorCorrected_Walk',channels:[],samplers:[]};
for (const [name] of target) {
  if (!source.has(name) || name === 'BoneRoot') continue;
  const node = doc.nodes.findIndex(n => n.name === name);
  for (const path of name === 'Hip' ? ['rotation','translation'] : ['rotation']) {
    const values = frames.map(frame => frame.get(name)[path].slice());
    if (path === 'rotation') for (let i=1; i<values.length; i++) {
      // Equivalent opposite-sign quaternion keys would make a visible full turn at a seam.
      if (values[i].reduce((sum,x,j) => sum+x*values[i-1][j],0) < 0) values[i] = values[i].map(x => -x);
    }
    const output = accessor(values,path === 'rotation' ? 'VEC4' : 'VEC3');
    const sampler = walk.samplers.push({input,output,interpolation:'LINEAR'})-1;
    walk.channels.push({sampler,target:{node,path}});
  }
}
doc.animations.push(walk);
doc.buffers[0].byteLength = offset;

const json = Buffer.from(JSON.stringify(doc));
const padded = Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,0x20)]);
const glb = Buffer.alloc(28+padded.length+offset);
glb.write('glTF'); glb.writeUInt32LE(2,4); glb.writeUInt32LE(glb.length,8);
glb.writeUInt32LE(padded.length,12); glb.write('JSON',16); padded.copy(glb,20);
glb.writeUInt32LE(offset,20+padded.length); glb.write('BIN\0',24+padded.length);
Buffer.concat(pieces).copy(glb,28+padded.length);
await writeFile(outputPath,glb);
