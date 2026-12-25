import assert from 'node:assert/strict';
import test from 'node:test';
import { InstancedBufferAttribute, OrthographicCamera, Scene, WebGPURenderer, type Mesh, type Points } from 'three/webgpu';
import ClippingContext from 'three/src/renderers/common/ClippingContext.js';
import RenderContext from 'three/src/renderers/common/RenderContext.js';
import RenderObject from 'three/src/renderers/common/RenderObject.js';
import RenderList from 'three/src/renderers/common/RenderList.js';
import { CheatCommandRegistry } from '../../src/debug/CheatCommandRegistry';
import { WalkersCheatCommand } from '../../src/debug/WalkersCheatCommand';
import { Crowd } from '../../src/game/Crowd';
import { Visitor } from '../../src/game/arrivals/Visitors';
import { Gate } from '../../src/game/Gate';
import { World } from '../../src/game/World';
import { levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { ENTRY_ANGLE } from '../../src/game/gate/GateContact';
import { referenceSettings } from '../../src/game/settings';

test('walkers off hides every crowd draw while collisions continue, then restores the current poses', t => {
  const crowd = new Crowd(), gate = new Gate();
  const original = Crowd.renderingEnabled;
  t.after(() => { Crowd.renderingEnabled = original; crowd.dispose(); gate.dispose(); });
  gate.apply(referenceSettings);
  const radius = gate.radius + 3, x = radius * Math.cos(ENTRY_ANGLE), z = radius * Math.sin(ENTRY_ANGLE);
  const first = crowd.traffic.addAtWheel(0, 1, x, z, gate.radius);
  const second = crowd.traffic.addAtWheel(0, 1, x + .1, z, gate.radius);
  const scene = new Scene(), camera = new OrthographicCamera(-20, 20, 20, -20, .1, 100);
  scene.add(crowd.root);
  camera.position.z = 25;
  camera.updateMatrixWorld();
  const renderer = new WebGPURenderer({ canvas: { width: 390, height: 844 } as HTMLCanvasElement });
  const pipeline = renderer.drawingPipeline, list = new RenderList(renderer.lighting, scene, camera);
  const renderContext = new RenderContext(), clipping = new ClippingContext();
  const meshes = () => {
    scene.updateMatrixWorld();
    pipeline.begin(camera, renderContext);
    pipeline.beginRenderList(list);
    pipeline.project(scene, camera, 0, list, clipping);
    pipeline.finishRenderList(list);
    return [...list.opaque, ...list.transparent].map(item => item.object as Mesh | Points);
  };
  const matrices = t.mock.method(crowd.root, 'updateMatrixWorld');
  const registry = new CheatCommandRegistry();
  registry.register(new WalkersCheatCommand());
  const errors: string[] = [];
  const command = (...args: string[]) => registry.execute('walkers', args, {
    print(text, tone) { if (tone === 'error') errors.push(text); }, toggleFpsOverlay: () => false, resetSave() {},
  });
  crowd.update(0, gate, 1);
  const placement = meshes()[0].geometry.getAttribute('personPlacement');
  assert.ok(placement instanceof InstancedBufferAttribute);
  assert.ok(matrices.mock.callCount() > 0);
  matrices.mock.resetCalls();
  const version = placement.version;
  command('off');
  command('off');
  command('invalid');
  assert.equal(errors.length, 1);
  const dt = 1 / 60;
  for (let i = 0; i < 6; i++) {
    gate.update(dt, crowd.traffic.load);
    crowd.tick(gate, dt);
    crowd.update(dt, gate, 1);
  }
  assert.equal(meshes().length, 0);
  assert.equal(matrices.mock.callCount(), 0);
  const render = t.mock.method(renderer, 'render', () => assert.fail('Hidden walkers submitted an atlas draw'));
  crowd.prepare(renderer);
  crowd.walkAtlas.bake(renderer); // The warm-up path can call the atlas directly.
  assert.equal(render.mock.callCount(), 0);
  assert.equal(placement.version, version);
  assert.equal(crowd.traffic.liveWalkers, 2);
  assert.ok(Math.hypot(first.x - second.x, first.z - second.z) > .42);
  command('on');
  crowd.update(0, gate, 1);
  assert.ok(meshes().length > 0);
  assert.ok(matrices.mock.callCount() > 0);
  assert.equal(placement.getX(0), Math.fround(first.x));
  assert.equal(placement.getY(0), Math.fround(first.z));
  first.kind = Visitor.Cat;
  const beforePrep = placement.version;
  command('prep');
  crowd.update(0, gate, 1);
  const prepared = meshes();
  assert.ok(prepared.some(object => 'isInstancedMesh' in object), 'guest accessory is still prepared');
  assert.ok(placement.version > beforePrep);
  assert.equal(crowd.root.parent, scene);
  function drawParameters(object: Mesh | Points) {
    const geometry = object.geometry;
    return RenderObject.prototype.getDrawParameters.call({
      object, geometry, material: object.material, group: null, drawRange: geometry.drawRange,
      getIndex: () => geometry.index,
    } as RenderObject);
  }
  for (const object of prepared) assert.equal(drawParameters(object), null);
  command('on');
  crowd.update(0, gate, 1);
  assert.deepEqual(meshes(), prepared);
  for (const object of prepared) assert.ok(drawParameters(object)!.instanceCount > 0);
  command();
  crowd.update(0, gate, 1);
  assert.equal(meshes().length, 0);
});

test('a crowd created while hidden applies its latest appearance when shown', t => {
  const original = Crowd.renderingEnabled;
  Crowd.renderingEnabled = false;
  const crowd = new Crowd(), gate = new Gate(), scene = new Scene();
  t.after(() => { Crowd.renderingEnabled = original; crowd.dispose(); gate.dispose(); });
  scene.add(crowd.root);
  const appearance = t.mock.method(crowd.walkAtlas, 'apply');
  const latest = { ...referenceSettings, humanColor: '#998877' };
  gate.apply(referenceSettings);
  crowd.apply(referenceSettings);
  crowd.apply(latest);
  crowd.update(0, gate, 1);
  assert.equal(crowd.root.parent, null);
  assert.equal(appearance.mock.callCount(), 0);
  Crowd.renderingEnabled = true;
  crowd.update(0, gate, 1);
  assert.equal(crowd.root.parent, scene);
  assert.equal(appearance.mock.callCount(), 1);
  assert.equal(appearance.mock.calls[0].arguments[0], latest);
});

test('a packed crowd includes arrivals during hidden frames when rendering resumes', t => {
  const world = new World();
  t.after(() => { Crowd.renderingEnabled = true; world.dispose(); });
  const run = new LevelRun(levels[0]);
  world.startRun({ run, data: { stationCredit: run.def.stations.map(() => 0) }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {}, admit() {} });
  world.resize(390, 844, 844);
  world.fillWalkerCrowd(1024);
  for (let i = 0; i < 4; i++) world.update(1 / 60);
  const lanes = world.plaza!.dense!;
  assert.ok(lanes.packed);
  const api = { ...lanes.packed['api'] };
  Object.assign(lanes.packed, { api });
  const plan = t.mock.method(api, 'draw_plan'), count = t.mock.method(api, 'count_visible');
  const suspend = t.mock.method(api, 'suspend_draw');
  assert.equal(lanes.drawn, 1024);
  Crowd.renderingEnabled = false;
  world.update(0);
  world.fillWalkerCrowd(2048);
  for (let i = 0; i < 3; i++) world.update(1 / 60);
  assert.equal(world.liveWalkerCount(), 2048);
  assert.equal(lanes.drawn, 0);
  assert.ok(lanes.visibleByStation.every(count => count === 0));
  assert.equal(suspend.mock.callCount(), 1);
  assert.equal(plan.mock.callCount(), 0);
  assert.equal(count.mock.callCount(), 0);
  Crowd.renderMode = 'prep';
  world.update(0);
  assert.equal(lanes.drawn, 2048);
  assert.equal(plan.mock.callCount(), 1);
  assert.equal(count.mock.callCount(), 1);
  const street = world['crowd']['dense']!.street;
  assert.equal(street.count, 2048);
  assert.equal(street.geometry.instanceCount, 0);
  Crowd.renderMode = 'on';
  world.update(0);
  assert.equal(street.geometry.instanceCount, street.count);
});
