// Use the animation-only Mixamo FBX for "Idle" / "Looking Over Both Shoulders".
// node assets/source/managers/retarget_field_idle.mjs /path/to/Idle.fbx
import { readFile, writeFile } from 'node:fs/promises';
import { AnimationMixer, Quaternion, Vector3 } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const source = new FBXLoader().parse(Uint8Array.from(await readFile(process.argv[2])).buffer, '');
const { scene: manager } = await new GLTFLoader().parseAsync(Uint8Array.from(await readFile(
  new URL('../../runtime/managers/pilot-field.glb', import.meta.url))).buffer, '');
const bone = name => source.getObjectByName('mixamorig' + name);
const orientation = name => bone(name).getWorldQuaternion(new Quaternion());
const point = name => bone(name).getWorldPosition(new Vector3());
const chestBind = orientation('Spine2').invert(), headBind = orientation('Head').invert();
const mixer = new AnimationMixer(source);
const clip = source.animations[0];
if (Math.abs(clip.duration - 4) > .05) throw Error('Expected the four-second Looking Over Both Shoulders clip');
mixer.clipAction(clip).play();

const fps = 30, frames = 90;
const times = [], rotations = { Torso: [], Head: [], ArmL: [], ArmR: [] }, positions = [];
const bind = name => manager.getObjectByName(name).quaternion;
const torsoBind = manager.getObjectByName('Torso').position;
mixer.setTime(.16);
const hipsStart = point('Hips');
for (let frame = 0; frame <= frames; frame++) {
  // Trim the quiet lead and tail, then ease back into the starting pose over the last six frames.
  mixer.setTime(.16 + 3.42 * frame / frames);
  const chest = orientation('Spine2').multiply(chestBind);
  const head = orientation('Head').multiply(headBind);
  const torsoTurn = new Quaternion().slerp(chest, .66);
  const headTurn = new Quaternion().slerp(chest.clone().invert().multiply(head), .68);
  const pose = { Torso: torsoTurn.clone().multiply(bind('Torso')), Head: headTurn.multiply(bind('Head')) };
  for (const [target, side, sign] of [['ArmL', 'Right', -1], ['ArmR', 'Left', 1]]) {
    // Each sleeve and mitten is rigid. Aim it toward the mocap wrist in chest space.
    const reach = point(side + 'Hand').sub(point(side + 'Arm')).normalize().applyQuaternion(chest.clone().invert());
    const rest = new Vector3(sign * .14, -1, .06).normalize();
    const swing = new Quaternion().setFromUnitVectors(rest, reach);
    pose[target] = swing.multiply(bind(target));
  }
  const wrap = Math.max(0, (frame - (frames - 6)) / 6);
  const blend = wrap * wrap * (3 - 2 * wrap);
  for (const [name, value] of Object.entries(pose)) {
    const values = rotations[name];
    if (frame) value.slerp(new Quaternion().fromArray(values), blend);
    values.push(...value.toArray());
  }
  const hips = point('Hips').sub(hipsStart).multiplyScalar(.005).add(torsoBind);
  hips.lerp(torsoBind, blend);
  positions.push(...hips.toArray());
  times.push(frame / fps);
}
const round = (_, v) => typeof v === 'number' ? Number(v.toFixed(6)) : v;
await writeFile(new URL('field-idle.json', import.meta.url), JSON.stringify({ times, positions, rotations }, round) + '\n');
