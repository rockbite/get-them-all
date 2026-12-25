import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Mesh, type Matrix4, type Object3D } from 'three/webgpu';
import { Shapes } from './Shapes';

// A static package model authored in Blender with vertex colours only
// (assets/source/lte/volcano-evacuation). Each named mesh is baked into
// Shapes for the shared clay batch; the file's own meshes are discarded.
export async function loadModel(bytes: Uint8Array) {
  const file = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  file.scene.updateMatrixWorld(true);
  const find = (name: string): Object3D => {
    const node = file.scene.getObjectByName(name);
    if (!node) throw Error('Missing model node ' + name);
    return node;
  };
  return {
    shapes(name: string, light = 1, placement?: Matrix4) {
      const mesh = find(name);
      if (!(mesh instanceof Mesh) || !mesh.geometry.getAttribute('color')) throw Error('Missing coloured mesh ' + name);
      const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      if (placement) g.applyMatrix4(placement);
      const shapes = new Shapes().model(g, light);
      g.dispose();
      return shapes;
    },
    node: find,
    dispose() {
      file.scene.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        node.geometry.dispose();
        for (const m of Array.isArray(node.material) ? node.material : [node.material]) m.dispose();
      });
    },
  };
}
