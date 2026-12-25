// Verify the serialized game and UI assets using the same loader and mixer as Three.js.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile, readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {AnimationMixer, LoopOnce, Quaternion, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const root=path.dirname(fileURLToPath(import.meta.url));
const requested=process.argv.slice(2);
const slugs=requested.length?requested:(await readdir(root,{withFileTypes:true}))
  .filter(entry=>entry.isDirectory()&&(entry.name==='pilot'||existsSync(path.join(root,entry.name,'character.py'))))
  .map(entry=>entry.name);
for(const slug of slugs.sort()){
  const row={slug};
  for(const kind of ['field','ui']){
    const bytes=await readFile(path.join(root,slug,slug+'-'+kind+'.glb'));
    const length=bytes.readUInt32LE(12);
    const json=JSON.parse(bytes.subarray(20,20+length).toString());
    // Texture appearance is checked in the actual reimported Blender render.
    // Omit image bindings in this Node-only playback check to avoid a DOM decoder.
    const animationInput=structuredClone(json);
    for(const material of animationInput.materials){
      for(const group of [material,material.pbrMetallicRoughness]){
        if(group)for(const key of Object.keys(group))if(key.endsWith('Texture'))delete group[key];
      }
    }
    const binary=bytes.subarray(28+length);
    animationInput.buffers[0].uri='data:application/octet-stream;base64,'+binary.toString('base64');
    if(!globalThis.ProgressEvent)globalThis.ProgressEvent=class {constructor(type,init){Object.assign(this,init);this.type=type;}};
    const model=await new GLTFLoader().parseAsync(JSON.stringify(animationInput),'');
    const bones={}, parts=[];
    model.scene.traverse(object=>{if(object.isBone)bones[object.name]=object;if(object.isSkinnedMesh)parts.push(object)});
    assert.equal(parts.length,json.meshes[0].primitives.length);
    const weighted=new Set();
    let triangles=0;
    for(const obj of parts){
      const geo=obj.geometry,weights=geo.attributes.skinWeight,joints=geo.attributes.skinIndex;
      triangles+=geo.index.count/3;
      for(const i of new Set(geo.index.array)){
        assert.equal(weights.getX(i),1,slug+' non-rigid vertex');
        assert.equal(weights.getY(i)+weights.getZ(i)+weights.getW(i),0);
        weighted.add(obj.skeleton.bones[joints.getX(i)].name);
      }
    }
    assert.deepEqual([...weighted].sort(),['ArmL','ArmR','Head','LegL','LegR','Torso']);
    assert.equal(Object.keys(bones).length,kind==='ui'?7:6);
    if(kind==='field'){
      assert.equal(json.materials.length,1);
      assert.equal(json.images?.length||0,0);
      assert.equal(parts.length,1);
    }else{
      assert.equal(bones.Head.parent.name,'Torso');
      assert.equal(bones.LegL.parent.name,'Root');assert.equal(bones.LegR.parent.name,'Root');
      const [clip]=model.animations;assert.equal(clip.name,'UI_Idle');assert.equal(clip.duration,3);
      const mixer=new AnimationMixer(model.scene),action=mixer.clipAction(clip);
      action.clampWhenFinished=true;action.setLoop(LoopOnce,1);action.play();
      function sample(time){
        mixer.setTime(time);model.scene.updateMatrixWorld(true);
        return Object.fromEntries(Object.entries(bones).map(([k,b])=>[k,[b.getWorldPosition(new Vector3()),b.getWorldQuaternion(new Quaternion())]]));
      }
      const start=sample(0),mid=sample(.75),end=sample(3);
      for(const name in bones){
        assert(start[name][0].distanceTo(end[name][0])<1e-5);
        assert(start[name][1].angleTo(end[name][1])<.001);
      }
      assert(start.Head[1].angleTo(mid.Head[1])>.15);
      for(const n of ['LegL','LegR'])assert(start[n][0].distanceTo(mid[n][0])<1e-6);
    }
    row[kind]={triangles,bytes:bytes.length,materials:json.materials.length,textures:json.images?.length||0};
  }
  console.log(JSON.stringify(row));
}
