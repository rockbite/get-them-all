import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Box3, Color, Mesh, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import type { SynthTone } from '../../src/audio/CueCatalog';
import { World } from '../../src/game/World';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import { ThrownPassenger, lensThwap } from '../../src/lte/eventClass/dinosaur-breakout/ThrownPassenger';

function visit(t: TestContext) {
  const world = new World(readSettings(preferred));
  world.resize(390, 844, 844);
  const scene = world.eventScene();
  const mouth = new Vector3(3, .71, 2), release = new Vector3(3.2, 1.62, 2.4);
  const samples: (number | undefined)[] = [];
  const sounds: { tones: readonly SynthTone[]; pan: number; cue?: string }[] = [];
  const rider = new ThrownPassenger({
    audio: { play(tones: readonly SynthTone[], pan = 0, cue?: string) {
      sounds.push({ tones, pan, cue });
      return true;
    } },
    scene, skin: { scene: { humanColor: '#424242', sleepingHumanColor: '#a61927' } },
  } as EventClassContext, (point, seconds) => {
    samples.push(seconds);
    point.copy(seconds === 1.18 ? release : mouth);
    return true;
  });
  t.after(() => { rider.dispose(); scene.release(); world.dispose(); });
  const root = scene.root.getObjectByName('Tossed passenger');
  assert.ok(root instanceof Mesh && root.material instanceof MeshBasicNodeMaterial);
  const tilt = () => new Quaternion().fromBufferAttribute(root.geometry.attributes.personTilt, 0);
  function bounds(onScreen = false) {
    const box = new Box3(), p = new Vector3();
    const shape = root.geometry.attributes, rotation = tilt();
    const pivot = -shape.personPlacement.getZ(0);
    root.updateWorldMatrix(true,false);
    const sample = (point: Vector3) => {
      point.applyMatrix4(root.matrixWorld);
      box.expandByPoint(onScreen ? point.project(scene.camera) : point);
    };
    for (let i = 0; i < shape.position.count; i++) {
      p.fromBufferAttribute(shape.position,i);
      p.y -= pivot;
      p.applyQuaternion(rotation);
      sample(p);
      if (shape.headCorner.getZ(i)) {
        // The native shader expands the four coincident head vertices into a disc.
        const head = new Vector3().fromBufferAttribute(shape.position,i);
        const radius = 2*pivot - head.y;
        head.y -= pivot;
        head.applyQuaternion(rotation);
        sample(head.clone().addScalar(radius));
        sample(head.clone().subScalar(radius));
      }
    }
    return box;
  }
  return { world, scene, mouth, release, samples, sounds, rider, root, tilt, bounds };
}

function near(actual: Vector3, expected: Vector3) {
  assert.ok(actual.distanceTo(expected) < 1e-8, `${actual.toArray()} differs from ${expected.toArray()}`);
}

test('mouth, street and lens throws use the native airborne walker mesh and shader', t => {
  const { rider, root, world } = visit(t);
  const native = world.crowd['flying'].body;
  assert.deepEqual(root.geometry.index!.array,native.geometry.index!.array);
  for (const name of ['position','normal','color','headCorner','limbJoint']) {
    assert.deepEqual(root.geometry.attributes[name].array,native.geometry.attributes[name].array);
    assert.notEqual(root.geometry.attributes[name],native.geometry.attributes[name]);
  }
  assert.equal(root.material.maskNode,native.material.maskNode);
  assert.equal(root.material.positionNode,native.material.positionNode);
  assert.equal(root.material.colorNode,native.material.colorNode);
  for (const onScreen of [false,true]) {
    rider.show('bite',3,2,.4,true,onScreen,0);
    for (const dt of [.3,.25,.82]) {
      rider.update(dt);
      assert.ok(root.visible);
      assert.equal(root.children.length,0);
    }
  }
});

test('a bite holds the matching articulated passenger in the live jaw and releases at the same point across long frames', t => {
  const { rider, root, mouth, release, samples } = visit(t);
  rider.show('bite', 3, 2, .4, true, false, 0);
  near(root.position, mouth);
  const gait = root.geometry.attributes.personGait;
  const phase = gait.getX(0);
  mouth.set(3.1, 1.29, 2.2);
  rider.update(.31);
  near(root.position, mouth);
  assert.ok(gait.getX(0) > phase && gait.getY(0) > 0);
  rider.update(.23);
  near(root.position, release);
  assert.equal(samples.filter(x => x === 1.18).length, 1);
  rider.update(.29);
  const inAir = root.position.clone();
  assert.ok(inAir.y > release.y);
  rider.show('bite', 3, 2, .4, true, false, .83);
  near(root.position, inAir);
  assert.equal(samples.filter(x => x === 1.18).length, 2);
});

test('a kick tumbles immediately, bounces twice off the actual ground and pops away without leaving a second crowd actor', t => {
  const { rider, root, tilt, samples, bounds } = visit(t);
  rider.show('kick', 0, 0, 0, false, false, 0);
  const start = root.position.clone(), original = tilt();
  rider.update(.30);
  assert.ok(root.position.z > start.z + .9 && root.position.y > start.y + .6);
  assert.ok(tilt().angleTo(original) > .5);
  rider.update(.82);
  assert.ok(bounds().min.y >= 0 && bounds().min.y < .025);
  rider.update(.15);
  assert.ok(bounds().min.y > .36);
  rider.update(.15);
  assert.ok(bounds().min.y >= 0 && bounds().min.y < .025);
  rider.update(.10);
  assert.ok(bounds().min.y > .08 && bounds().min.y < .2);
  rider.update(.38);
  assert.ok(root.scale.x > 0 && root.scale.x < .6 && bounds().min.y >= 0);
  rider.update(.05);
  assert.equal(root.visible, false);
  assert.deepEqual(samples, []);
});

test('a street throw blinks toward white for a moment on the hit and release, then keeps its own colour', t => {
  const { rider, root } = visit(t);
  const paint = () => root.material.color;
  const red = new Color('#a61927');
  rider.show('bite', 3, 2, .4, true, false, 0);
  assert.ok(paint().g > .45 && paint().g < .7, 'a soft blink, not pure white');
  rider.show('bite', 3, 2, .4, true, false, .2);
  assert.ok(paint().equals(red), 'back to its colour in the jaws');
  rider.show('bite', 3, 2, .4, true, false, .54 + .02);
  assert.ok(paint().g > .3, 'blinks again as it is let go');
  rider.show('bite', 3, 2, .4, true, false, .54 + .66);
  assert.ok(paint().equals(red), 'no glow in flight');
  rider.show('kick', 0, 0, 0, false, false, 1.12 + .55);
  assert.ok(paint().equals(new Color('#424242')));
  rider.show('kick', 0, 0, 0, false, true, 0);
  assert.ok(paint().equals(new Color('#424242')), 'the throw at the screen keeps its colour');
});

test('the close throw keeps the walker proportions on the glass and slides off the bottom', t => {
  const { rider, root, scene, world, bounds } = visit(t);
  rider.show('kick', -2, 1, .6, false, true, .82);
  const center = root.position.clone().project(scene.camera);
  const splat = bounds(true);
  assert.ok(splat.max.y - splat.min.y > .28);
  assert.equal(root.scale.z, root.scale.x);
  assert.ok(splat.min.z > -1 && splat.max.z < 1);
  world.camera.position.add(new Vector3(10, 2, 5));
  world.camera.lookAt(2, .6, -4);
  world.camera.zoom *= 1.8;
  world.camera.updateProjectionMatrix();
  rider.update(.40);
  const stuck = root.position.clone().project(scene.camera);
  assert.ok(Math.abs(stuck.x - center.x) < 1e-8 && Math.abs(stuck.y - center.y) < 1e-8);
  rider.update(.90);
  const bottom = bounds(true);
  assert.ok(bottom.max.y < -1, 'the entire rider should pass below the screen');
  rider.update(.15);
  assert.equal(root.visible, false);
});

test('a connected kick arcs to the jaws, stays in the mouth and gets one final throw', t => {
  const { rider, root, mouth, release, samples } = visit(t);
  rider.show('kick', 0, -1, .7, true, false, 0, true);
  near(root.position, new Vector3(0, .5, -1));
  rider.update(.6);
  assert.ok(root.position.y > mouth.y + .9 && root.position.z > -1 && root.position.z < mouth.z);
  rider.update(.58);
  near(root.position, mouth);
  mouth.set(2.9, 1.38, 2.2);
  rider.update(.4);
  near(root.position, mouth);
  rider.update(.14);
  near(root.position, release);
  rider.update(.3);
  const thrown = root.position.clone();
  assert.ok(thrown.y > release.y + .6 && samples.filter(t => t === 1.18).length === 1);
  rider.show('kick', 0, -1, .7, true, false, 2.02, true);
  near(root.position, thrown);
  rider.clear();
  rider.update(.1);
  assert.equal(root.visible, false);
  rider.dispose();
  rider.show('kick', 0, 0, 0, true, false, 0);
  assert.equal(root.visible, false);
});

test('the lens thwap plays on a visible impact and stays silent on restoration or skipped frames', t => {
  const { rider, sounds } = visit(t);
  rider.show('bite', 1, 0, .4, true, true, .54 + .82 - .02);
  rider.update(.04);
  rider.update(.05);
  rider.update(.25);
  assert.equal(sounds.length, 1);
  assert.equal(sounds[0].tones, lensThwap);
  assert.equal(sounds[0].cue, 'lensThwap');
  assert.ok(Math.abs(sounds[0].pan) < .25);

  rider.show('kick', 1, 0, .4, false, true, .82 + .12);
  rider.update(.05);
  rider.show('kick', 1, 0, .4, false, true, 0);
  rider.update(1.16);
  rider.show('kick', 1, 0, .4, false, false, .81);
  rider.update(.04);
  assert.equal(sounds.length, 1);
});
