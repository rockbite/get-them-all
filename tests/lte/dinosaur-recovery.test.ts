import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Matrix4, Texture, Vector2, Vector3, type SkinnedMesh } from 'three/webgpu';
import { ClayPart } from '../../src/game/batch/ClayBatch';
import type { EventEconomySave } from '../../src/lte/economy/EventEconomyState';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import { createRecoveryRig, holdingBay, recovery } from '../../src/lte/eventClass/dinosaur-breakout/DinosaurRecovery';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import * as renderer from '../../src/lte/eventClass/rendererApi';
import { openDinosaurVenue, rawSkin } from './dinosaurVenue';

const base = new URL(`../../backend/lte/skins/dinosaur-breakout/${rawSkin.version}/`, import.meta.url);
const fleet = ['RangerJeep','FieldPickup','Medical4x4','SafariTransport','RecoveryWrecker'];
function skipTextureDecoding(t: TestContext) {
  const parse = GLTFLoader.prototype.parseAsync;
  t.mock.method(GLTFLoader.prototype, 'parseAsync', function(this: GLTFLoader, data: ArrayBuffer, path: string) {
    return parse.call(this.register(() => ({ name: 'test-texture', loadTexture: async () => new Texture() })), data, path);
  });
}
async function visit(t: TestContext, saved?: EventEconomySave) {
  const v = openDinosaurVenue(saved);
  v.world.resize(390,844,844);
  const gameplay = eventGameplay(v.world,v.economy);
  const module = await import(new URL('behavior.mjs',base).href);
  const event = module.bind({'three/webgpu': renderer, 'three/addons/loaders/GLTFLoader.js': {GLTFLoader}})({
    scene: v.scene, skin: rawSkin, gameplay, get read() { return v.economy.model; },
    asset: (key: string) => readFileSync(new URL(key+'.glb',base)),
    audio: { play: () => false }, layer: {},
  } as unknown as EventClassContext);
  t.after(() => {event.dispose(); v.dispose();});
  await event.ready;
  if (saved) event.onResume(); else event.onStart();
  return { ...v, event, gameplay, state: gameplay.state };
}
function capture(v: Awaited<ReturnType<typeof visit>>) {
  const round = v.economy.packageAction!.instance!;
  assert.ok(v.economy.reservePackageAction(round));
  assert.ok(v.economy.grantPackageAction('capture-'+round,undefined,round));
  v.event.update(0);
}
function near(a: number,b: number) { assert.ok(Math.abs(a-b)<1e-5,`Expected ${a} to equal ${b}`); }

test('the whole holding bay sits beyond the unloading areas, even while the stops are locked', t => {
  const v = openDinosaurVenue();
  t.after(() => v.dispose());
  const bay = holdingBay(v.scene);
  const { approachAxis: axis } = v.scene;
  const center = new Vector3();
  for (const [slot] of v.economy.stationIds.entries()) {
    assert.ok(v.scene.stationCenter(slot, center));
    const gap = (bay.x - center.x) * axis.x + (bay.z - center.z) * axis.z;
    assert.ok(gap > 4, 'leave clearance for the cage and unloading passengers at stop ' + slot);
  }
});

test('the winch line stays attached and exits the top of the shot at every zoom', t => {
  const v = openDinosaurVenue();
  t.after(() => v.dispose());
  const { sling, placeSling } = createRecoveryRig(v.scene);
  const cable = sling.getObjectByName('Ranger winch cable')!;
  const center = new Vector2();
  const { x, z } = holdingBay(v.scene);
  for (const [width, height] of [[390,844], [844,390]]) {
    v.world.resize(width,height,height);
    for (const scale of [.001, 4, 100]) {
      v.world.moveCamera(center,center,scale,.4);
      const camera = v.world.camera;
      camera.updateWorldMatrix(true,false);
      const age = 1.5;
      placeSling(x,recovery.lift(age),z,.7,age);
      const hook = cable.localToWorld(new Vector3());
      near(hook.distanceTo(new Vector3(x,recovery.lift(age)+3.05,z)),0);
      const tip = cable.localToWorld(new Vector3(0,1,0)).project(camera);
      hook.project(camera);
      assert.ok(tip.y > 1, 'the cable end is visible in the viewport');
      near(tip.x,hook.x);
      near(tip.z,hook.z);
      for (const endpoint of [0, recovery.crateDrop]) {
        placeSling(x,0,z,.7,endpoint);
        assert.ok(sling.getWorldPosition(new Vector3()).project(camera).y > 1, 'harness must reel out of the frame');
      }
    }
  }
});

test('a capture hoists clear of traffic, resumes in midair, and always lands in the marked bay', async t => {
  skipTextureDecoding(t);
  let v = await visit(t);
  assert.equal(v.economy.packageAction!.header, undefined, 'The cage offer must show its action illustration');
  assert.equal(rawSkin.assets['action-art'].file, 'action-art.webp');
  const pad = v.scene.root.getObjectByName('Holding bay corners')!;
  const bay = pad.position.clone(), yaw = pad.rotation.y;
  v.event.update(30.8);
  assert.equal(v.state.phase,5);
  const from = new Vector3(v.state.x,0,v.state.z);
  assert.ok(bay.distanceTo(from)>1);
  capture(v);
  v.event.update(1.4);
  const inFlight = () => {
    v.scene.root.updateMatrixWorld(true);
    const body = v.scene.root.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
    const sling = v.scene.root.getObjectByName('Ranger recovery sling')!;
    assert.ok(sling.visible);
    assert.ok(new Box3().setFromObject(body,true).min.y>3,'Soles must clear every vehicle roof');
    return sling.getWorldPosition(new Vector3());
  };
  const middle = inFlight();
  assert.ok(Math.hypot(middle.x-from.x,middle.z-from.z)>.1);
  assert.ok(Math.hypot(middle.x-bay.x,middle.z-bay.z)>.1);
  v = await visit(t,v.economy.save(1000));
  near(inFlight().distanceTo(middle),0);
  function docked() {
    v.scene.root.updateMatrixWorld(true);
    const sling = v.scene.root.getObjectByName('Ranger recovery sling')!;
    assert.equal(sling.visible,false);
    const crate = v.scene.root.getObjectByName('Dinosaur transport cage')!;
    assert.equal(crate.visible,true);
    near(crate.position.x,bay.x); near(crate.position.z,bay.z);
    const crateBounds = new Box3().makeEmpty();
    crate.traverse(part => {
      if (!(part instanceof ClayPart)) return;
      part.geometry.computeBoundingBox();
      crateBounds.union(part.geometry.boundingBox!.clone().applyMatrix4(part.matrixWorld));
    });
    for (const name of fleet) {
      const car = v.scene.root.getObjectByName(name) as ClayPart;
      const carBounds = car.geometry.boundingBox!.clone().applyMatrix4(car.matrixWorld);
      assert.equal(carBounds.intersectsBox(crateBounds),false,name+' overlaps the holding bay');
    }
    near(v.state.x,bay.x); near(v.state.z,bay.z); near(v.state.yaw,yaw);
    const body = v.scene.root.getObjectByProperty('isSkinnedMesh',true)!;
    const bounds = new Box3().setFromObject(body,true);
    assert.ok(bounds.min.y >= -.02 && bounds.min.y < .15, `Docked feet at ${bounds.min.y}`);
  }
  v.event.update(3);
  docked();
  v.event.update(295.5);
  assert.equal(v.state.phase,2);
  v.event.update(1.4);
  assert.equal(v.state.phase,0);
  v.event.update(8);
  assert.ok(Math.hypot(v.state.x-bay.x,v.state.z-bay.z)>1,'walk out of the bay after escape');
  capture(v);
  v.event.update(4);
  docked();
});

test('patrol and pursuit keep moving between five vehicle lanes', async t => {
  skipTextureDecoding(t);
  const { world, economy, session, event, state } = await visit(t);
  let x = state.x, z = state.z, paused = 0;
  for (let frame = 0; frame < 240 * 30; frame++) {
    if (frame === 90 * 30) {
      economy.runtime.setCash('1e2040');
      for (const id of economy.stationIds) economy.buyStation(id, 1);
    }
    world.update(1 / 30);
    if (frame >= 90 * 30 && frame < 95 * 30 && economy.readyToWake(0)) economy.sendManualTrip(0);
    const dt = session.takeActiveSeconds();
    const beforeX = state.x, beforeZ = state.z, beforeWalk = state.walk, beforePhase = state.phase;
    event.update(dt);
    if (beforePhase === 0 && state.phase === 0) {
      const travel = Math.hypot(state.x - beforeX, state.z - beforeZ);
      const clipTravel = (state.walk - beforeWalk) * (1.07 / (34 / 24));
      assert.ok(clipTravel <= travel + 1e-7, `Feet stepped farther than hips moved at frame ${frame}`);
    }
    // Track displacement from one spot. Turning or jittering against a bumper is still a stall.
    if (state.phase !== 0 || Math.hypot(state.x-x, state.z-z) > .3) {
      x = state.x; z = state.z; paused = 0;
    } else paused += dt;
    assert.ok(paused < 4, `Stalled on patrol or approach at ${x}, ${z}, frame ${frame}`);
  }
});

test('a walker caught between two vehicle turning margins finds a clear way out', async t => {
  skipTextureDecoding(t);
  const { event, state } = await visit(t);
  const start = { x: 5.177, z: 18.753, yaw: 2.287, waypoint: 0 };
  Object.assign(state, start);
  for (let i = 0; i < 180; i++) event.update(1 / 30);
  assert.ok(Math.hypot(state.x - start.x, state.z - start.z) > 2, 'escape the overlap in six seconds');
});

test('the dinosaur commits to a bite when a tight queue straddles its hips', async t => {
  skipTextureDecoding(t);
  const { event, gameplay, state } = await visit(t);
  Object.assign(state, { x: -4.79, z: 31.63, yaw: 5.22, waypoint: 3, cooldown: 0 });
  for (const [x, z] of [[-4.42, 32.24], [-5.06, 31.06], [-4.67, 31.59]])
    gameplay.spawnWalkers(0, 1, '1', x, z);
  // Leave the queue stationary so that only the dinosaur can change the nearest rider.
  for (let i = 0; i < 90; i++) event.update(1 / 30);
  assert.ok(state.throwIndex > 0, 'reach a queued rider within three seconds');
});

test('the dinosaur clears all five ranger vehicles during real departures, pursuit and stampedes', async t => {
  skipTextureDecoding(t);
  const { world, scene, economy, session, event, state } = await visit(t);
  const cars = fleet.map(name => scene.root.getObjectByName(name) as ClayPart);
  const point = new Vector3(), toCar = new Matrix4();
  const body = scene.root.getObjectByProperty('isSkinnedMesh',true) as SkinnedMesh;
  let raging = 0, attacks = 0, passing = 0;
  for (const id of economy.stationIds) {
    economy.runtime.setBusinessLevel(id,81);
    economy.runtime.setHostAutomation(id,true);
  }
  for (let i=0; i<100*30; i++) {
    world.update(1/30);
    event.update(session.takeActiveSeconds());
    if (state.phase === 5) raging++;
    if (state.phase === 1 || state.phase === 4) attacks++;
    scene.root.updateMatrixWorld(true);
    const sin = Math.sin(state.yaw), cos = Math.cos(state.yaw);
    for (const car of cars) {
      if (!car.visible) continue;
      car.updateWorldMatrix(true,false);
      const bounds = car.geometry.boundingBox!;
      if (Math.hypot(car.matrix.elements[12]-state.x,car.matrix.elements[14]-state.z)>7) continue;
      passing++;
      if (i % 12 === 0) {
        toCar.copy(car.matrixWorld).invert().multiply(body.matrixWorld);
        for (let vertex=0; vertex<body.geometry.attributes.position.count; vertex++) {
          body.getVertexPosition(vertex,point).applyMatrix4(toCar);
          assert.ok(!bounds.containsPoint(point),`Skinned body inside ${car.name} at frame ${i}, phase ${state.phase}`);
        }
      }
      // Independently sample nose, torso, tail and flanks in the visible vehicle's own axes.
      for (const z of [-2,-1,0,1,2.1]) for (const x of [-.54,0,.54]) {
        point.set(state.x+x*cos+z*sin,.9,state.z-x*sin+z*cos);
        car.worldToLocal(point);
        assert.ok(!bounds.containsPoint(point),`Crossed ${car.name} at frame ${i}, phase ${state.phase}`);
      }
    }
  }
  assert.ok(raging>0 && attacks>0 && passing>0,`rage ${raging}, attacks ${attacks}, near vehicles ${passing}`);
});

test('a stampede from the rear depots crosses the packed wheel approach and charges real fares', async t => {
  skipTextureDecoding(t);
  const { economy, event, gameplay, scene, session, state, world } = await visit(t);
  economy.runtime.setCash('1e2040');
  for (const id of economy.stationIds) economy.buyStation(id, 1);
  const { gate, approachAxis: axis } = scene;
  const point = (depth: number, side: number) => ({
    x: gate.offsetX + axis.x * (gate.radius + depth) + axis.z * side,
    z: gate.offsetZ + axis.z * (gate.radius + depth) - axis.x * side,
  });
  const crowd = point(6, 0);
  assert.equal(gameplay.spawnWalkers(0, 1500, '7', crowd.x, crowd.z), 1500);
  for (let i = 0; i < 11*60; i++) { world.update(1/60); session.takeActiveSeconds(); }

  const stragglers = point(13.5, -2.5);
  gameplay.spawnWalkers(1, 20, '7', stragglers.x, stragglers.z);
  Object.assign(state, point(13, -3), { yaw: Math.atan2(axis.x, axis.z), rageClock: 29.999, cooldown: 3 });
  const hit = gameplay.hitWalkers.bind(gameplay);
  let total = 0, queueLosses = 0;
  t.mock.method(gameplay, 'hitWalkers', (...args: Parameters<typeof hit>) => {
    const before = economy.transit.unpaid(0);
    const removed = hit(...args);
    queueLosses += before - economy.transit.unpaid(0);
    total += removed;
    return removed;
  });
  for (let i = 0; i < 10*60; i++) { world.update(1/60); event.update(session.takeActiveSeconds()); }
  assert.equal(state.rageLossCount, total);
  assert.ok(queueLosses >= 85, `Only ${queueLosses} packed-queue fares lost during the charge`);
});

for (const [step, side] of [[0, -.62], [1, .62]] as const) {
  test(`the swinging ${step ? 'left' : 'right'} foot kicks a passenger before touchdown`, async t => {
    skipTextureDecoding(t);
    const { economy, event, gameplay, scene, state } = await visit(t);
    event.update(30.651 + .27 * step);
    const { x, z, yaw } = state, fore = -.36;
    const point = (side: number) => ({
      x: x + Math.cos(yaw) * side + Math.sin(yaw) * fore,
      z: z - Math.sin(yaw) * side + Math.cos(yaw) * fore,
    });
    const contact = point(side), clear = point(Math.sign(side) * 2.2);
    scene.root.updateMatrixWorld(true);
    const skin = scene.root.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
    const vertex = new Vector3();
    let overlapsFoot = false;
    for (let i = 0; i < skin.geometry.getAttribute('position').count && !overlapsFoot; i++) {
      skin.getVertexPosition(i, vertex).applyMatrix4(skin.matrixWorld);
      overlapsFoot = vertex.y < .35 && Math.hypot(vertex.x - contact.x, vertex.z - contact.z) < .22;
    }
    assert.ok(overlapsFoot, 'The visible toe must overlap this passenger at lift-off');
    gameplay.spawnWalkers(0, 1, '7', contact.x, contact.z);
    gameplay.spawnWalkers(1, 1, '7', clear.x, clear.z);
    event.update(.181);
    assert.equal(economy.transit.unpaid(0), 0);
    assert.equal(economy.transit.unpaid(1), 1);
    assert.equal(state.rageLossCount, 1);
    assert.ok(scene.root.getObjectByName('Stampede footfalls and fallen passengers')!.visible);
  });
}
