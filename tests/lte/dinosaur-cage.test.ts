import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Texture, Vector3, type MeshPhysicalNodeMaterial, type SkinnedMesh } from 'three/webgpu';
import { World } from '../../src/game/World';
import { ClayPart } from '../../src/game/batch/ClayBatch';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import { createDinosaurArt } from '../../src/lte/eventClass/dinosaur-breakout/DinosaurArt';

test('the closed crate fits the painted Allosaurus through its full idle and swings open on a rigid hinge', async t => {
  // Geometry and animation use the complete package assets. The CPU-only test skips JPEG decoding.
  const parse = GLTFLoader.prototype.parseAsync;
  const textures = () => ({ name: 'geometry-test', loadTexture: async () => new Texture() });
  t.mock.method(GLTFLoader.prototype, 'parseAsync', function(this: GLTFLoader, data: ArrayBuffer, path: string) {
    return parse.call(this.register(textures), data, path);
  });
  const world = new World(readSettings(preferred)), scene = world.eventScene();
  const art = createDinosaurArt({
    asset: (key: string) => readFileSync(new URL(`../../backend/lte/skins/dinosaur-breakout/22/${key}.glb`, import.meta.url)),
    scene,
  } as EventClassContext);
  t.after(() => { art.dispose(); scene.release(); world.dispose(); });
  await art.ready;
  function pose(mode: 'walk' | 'bite' | 'caged' | 'escape', seconds: number) {
    art.pose(0, 0, 0, mode, seconds);
    scene.root.updateMatrixWorld(true);
  }
  pose('caged', 1);
  const cage: ClayPart[] = [];
  scene.root.getObjectByName('Dinosaur transport cage')!.traverse(node => { if (node instanceof ClayPart) cage.push(node); });
  assert.equal(cage.length, 2);
  const [frame, door] = cage;
  const allosaurus = scene.root.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
  assert.ok(allosaurus);
  assert.ok(frame.parent?.visible);
  const skin = allosaurus.material as MeshPhysicalNodeMaterial;
  assert.ok(skin.map && skin.normalMap && skin.map !== skin.normalMap);
  assert.equal(skin.map.channel, 1);
  assert.equal(skin.normalMap.channel, 0);
  assert.ok(Math.abs(skin.normalScale.x - .7) < 1e-6);
  assert.equal(skin.roughness, .91);
  assert.equal(skin.specularIntensity, .48);


  // Probe the actual inner faces of the lower wraparound rail and middle roof crossmember.
  const material = new MeshBasicMaterial({ side: DoubleSide });
  t.after(() => material.dispose());
  const panels = cage.map(part => {
    const mesh = new Mesh(part.geometry, material);
    mesh.matrixWorld.copy(part.matrixWorld);
    return mesh;
  });
  const ray = new Raycaster();
  function clearanceLimit(x: number, y: number, z: number) {
    ray.set(new Vector3(0, .25, .117), new Vector3(x, y, z));
    const hit = ray.intersectObjects(panels, false)[0];
    assert.ok(hit, 'Missing interior rail or roof');
    return hit.point.dot(ray.ray.direction);
  }
  const idle = new Box3();
  // Include every frame after the gate has fully closed and across a complete idle loop.
  for (let sample = 24; sample <= 4 * 24; sample++) {
    pose('caged', sample / 24);
    idle.expandByObject(allosaurus, true);
  }
  assert.ok(idle.min.y >= -0.01, 'Feet below ground in the closed cage');
  const size = idle.getSize(new Vector3());
  assert.ok(size.z > 4.1 && size.z < 4.3, 'The compact Allosaurus should span about 4.2 units');
  assert.ok(size.x > 1.15 && size.x < 1.22, 'The compact body retains its original stance width');
  const gaps = {
    left: clearanceLimit(-1, 0, 0) + idle.min.x,
    right: clearanceLimit(1, 0, 0) - idle.max.x,
    roof: clearanceLimit(0, 1, 0) - idle.max.y,
    rear: clearanceLimit(0, 0, -1) + idle.min.z,
    front: clearanceLimit(0, 0, 1) - idle.max.z,
  };
  for (const [wall, gap] of Object.entries(gaps)) {
    assert.ok(gap > 0.035 && gap < 0.28, `${wall} clearance was ${gap} world units`);
  }

  const vertices = door.geometry.getAttribute('position'), point = new Vector3();
  const hinge = door.getWorldPosition(new Vector3());
  const hingeOnFrame = frame.worldToLocal(hinge.clone());
  let latch = 0;
  const radii = Array.from({ length: vertices.count }, (_, i) => {
    if (vertices.getX(i) > vertices.getX(latch)) latch = i;
    return door.localToWorld(point.fromBufferAttribute(vertices, i)).distanceTo(hinge);
  });
  function latchDirection() {
    const p = frame.worldToLocal(door.localToWorld(point.fromBufferAttribute(vertices, latch))).sub(hingeOnFrame);
    return Math.atan2(p.z, p.x);
  }
  const closed = latchDirection();
  let previous = 0;
  for (const seconds of [0.24, 0.32, 0.5]) {
    pose('escape', seconds);
    door.getWorldPosition(hinge);
    assert.ok(frame.localToWorld(hingeOnFrame.clone()).distanceTo(hinge) < 1e-5, 'Gate detached from hinge');
    for (let i = 0; i < vertices.count; i++) {
      const radius = door.localToWorld(point.fromBufferAttribute(vertices, i)).distanceTo(hinge);
      assert.ok(Math.abs(radius - radii[i]) < 1e-5, 'Gate deformed while opening');
    }
    const opening = latchDirection() - closed;
    assert.ok(opening > previous);
    previous = opening;
  }
  assert.ok(previous > Math.PI / 2, 'Gate failed to swing clear of the opening');

  // Check the same local contact centers exercised with real passengers by the encounter tests.
  function lowestSkinAt(x: number, z: number, radius: number) {
    let lowest = Infinity;
    for (let i = 0; i < allosaurus.geometry.getAttribute('position').count; i++) {
      allosaurus.getVertexPosition(i, point).applyMatrix4(allosaurus.matrixWorld);
      if (Math.hypot(point.x - x, point.z - z) < radius) lowest = Math.min(lowest, point.y);
    }
    return lowest;
  }
  for (const foot of [{ seconds: 0, x: .387, z: .62 }, { seconds: 34 / 24, x: -.388, z: .63 }]) {
    pose('walk', foot.seconds);
    const sole = lowestSkinAt(foot.x, foot.z, .20);
    assert.ok(sole >= 0 && sole < .045, 'The striking sole must touch the ground at its passenger');
    assert.ok(lowestSkinAt(-foot.x, foot.z, .20) > .3, 'Opposite foot must be clear of that passenger');
  }
  pose('bite', 0);
  assert.ok(lowestSkinAt(.005, 1.95, .20) > 1.2, 'Jaws start above the crowd');
  pose('bite', .64);
  const jaw = lowestSkinAt(.005, 1.95, .20);
  assert.ok(jaw > .65 && jaw < .95, 'Closing jaws must pass through the biting passenger');
  let released = 0;
  for (const texture of [skin.map, skin.normalMap]) texture.addEventListener('dispose', () => released++);
  art.dispose();
  assert.equal(released, 2);
});
