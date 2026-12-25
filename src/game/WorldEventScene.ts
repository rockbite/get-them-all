import { Group, Mesh, type Scene, type Camera, type BufferGeometry, type Vector3, type Object3D } from 'three/webgpu';
import { ClayPart, type ClayPaint } from './batch/ClayBatch';
import type { SceneArt } from './batch/SceneArt';
import type { Gate } from './Gate';
import { gateAxis } from './gate/GateContact';

export function createEventScene(art: SceneArt, scene: Scene, camera: Camera, gate: Gate,
  center: (slot: number) => { x: number; z: number } | undefined) {
  const root = new Group();
  const parts: ClayPart[] = [];
  const replaced: ClayPart[] = [];
  let collecting = false;
  scene.add(root);
  return {
    root, camera, approachAxis: gateAxis, output: art.output,
    gate: {
      get offsetX() { return gate.offsetX; },
      get offsetZ() { return gate.offsetZ; },
      get radius() { return gate.radius; },
      get wallAngle() { return gate.wallAngle; },
    },
    paint: (roughness: number) => art.clay.paint(roughness),
    // A hidden service still costs all of its triangles in the shared draw. Omit only the
    // replaced solids, retaining the service transforms, hit geometry and ground decals.
    replaceSolids(node: Object3D) {
      if (!collecting) throw Error('Replace station art inside buildParts');
      node.traverse(child => {
        if (child instanceof ClayPart && !replaced.includes(child)) replaced.push(child);
      });
    },
    buildParts<T>(build: () => T) {
      const start = parts.length;
      const before = replaced.length;
      collecting = true;
      try {
        const value = build();
        art.clay.replaceParts(replaced.slice(before),parts.slice(start));
        return value;
      } catch (error) {
        replaced.length = before;
        throw error;
      } finally { collecting = false; }
    },
    clay(geometry: BufferGeometry, paint: ClayPaint) {
      const part = new ClayPart(geometry, paint);
      if (!collecting) art.clay.replaceParts([], [part]);
      parts.push(part);
      root.add(part);
      return part;
    },
    stationCenter(slot: number, out: Vector3) {
      const point = center(slot);
      if (!point) return false;
      out.set(gate.offsetX + point.x, 0, gate.offsetZ + point.z);
      return true;
    },
    release() {
      art.clay.replaceParts(parts, replaced.filter(part => {
        // A venue change may already have detached and disposed the old stations.
        for (let p = part.parent; p; p = p.parent) if (p === scene) return true;
        return false;
      }));
      replaced.length = 0;
      parts.length = 0;
      root.traverse(node => {
        if (node instanceof ClayPart || node instanceof Mesh) node.geometry.dispose();
        if (node instanceof Mesh) for (const m of Array.isArray(node.material) ? node.material : [node.material]) m.dispose();
      });
      root.clear();
      root.removeFromParent();
    },
  };
}
