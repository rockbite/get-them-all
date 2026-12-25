import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector2, type Mesh, type InstancedBufferGeometry, type WebGPURenderer } from 'three/webgpu';
import { WalkersCheatCommand } from '../../src/debug/WalkersCheatCommand';
import { Crowd } from '../../src/game/Crowd';
import { World } from '../../src/game/World';
import { CrowdMeshBudget } from '../../src/game/crowd/CrowdMeshBudget';
import { levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';

test('higher-priority batches keep their meshes and the street recovers only after sustained headroom', () => {
  const budget = new CrowdMeshBudget();
  function frame(streetCount: number) {
    budget.beginFrame(.125);
    assert.equal(budget.select('gate', 'walker', 300), 'walker');
    assert.equal(budget.select('station', 'walker', 200), 'walker');
    return budget.select('street', 'walker', streetCount);
  }
  assert.equal(frame(750), 'walker');
  assert.equal(frame(751), 'sprite');
  assert.equal(frame(500), 'sprite');
  assert.equal(frame(501), 'sprite'); // Interrupt recovery.
  for (let i = 0; i < 3; i++) assert.equal(frame(500), 'sprite');
  assert.equal(frame(500), 'walker');
});

test('the same packed street at mesh zoom uses sprites automatically and retains every submitted walker', t => {
  const world = new World(), run = new LevelRun(levels[0]);
  const previous = Crowd.detailOverride, rendering = Crowd.renderingEnabled;
  t.after(() => { Crowd.detailOverride = previous; Crowd.renderingEnabled = rendering; world.dispose(); });
  world.startRun({ run, data: { stationCredit: run.def.stations.map(() => 0) }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {}, admit() {} });
  world.resize(390, 844, 1688);
  world.fillWalkerCrowd(48104);
  world.update(1 / 60);
  const center = new Vector2();
  world.zoomCamera(center, center, 11);
  const crowd = world['crowd'], street = crowd['dense']!.street;
  const cheat = new WalkersCheatCommand();
  function triangles(mode: string) {
    cheat.execute([mode], { print(message, tone) { if (tone === 'error') assert.fail(message); },
      toggleFpsOverlay: () => false, resetSave() {} });
    world.update(0);
    let total = 0;
    street.root.traverseVisible(object => {
      const mesh = object as Mesh<InstancedBufferGeometry>;
      if (mesh.isMesh) total += mesh.geometry.index!.count / 3 * mesh.geometry.instanceCount;
    });
    return total;
  }
  const meshTriangles = triangles('mesh');
  const submitted = street.count;
  assert.ok(submitted > 1250);
  assert.ok(meshTriangles >= submitted * 78);
  assert.equal(triangles('sprite'), submitted * 2);
  assert.equal(triangles('auto'), submitted * 2);
  assert.equal(crowd['tier'], 'walker');
  assert.equal(world.liveWalkerCount(), 48104);
  const bake = t.mock.method(crowd.walkAtlas, 'bake', () => {});
  crowd.prepare({} as WebGPURenderer);
  assert.equal(bake.mock.callCount(), 1);
});
