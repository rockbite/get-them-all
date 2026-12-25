import assert from 'node:assert/strict';
import test from 'node:test';
import { RescueDemo } from '../../src/game/minigame/RescueDemo';

test('the rescue demonstration separates the cast and finishes only after pocketing the gems', () => {
  const demo = new RescueDemo();
  let gemHold = 0;
  while (!demo.complete) {
    demo.update(1 / 60);
    for (const actor of demo.actors) assert.ok(actor.phase >= 0 && actor.phase < Math.PI * 2,
      'walk phases must stay inside the shared baked animation atlas');
    for (let i = 0; i < demo.actors.length; i++) for (let j = i + 1; j < demo.actors.length; j++) {
      const a = demo.actors[i], b = demo.actors[j];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > .65, 'the demonstration must never depict contact or overlapping people');
    }
    if (demo.gemReveal === 1 && demo.gemPocket === 0) gemHold += 1 / 60;
    if (demo.gemPocket < 1) assert.equal(demo.complete, false);
  }
  assert.ok(gemHold >= .95 && gemHold <= 1.05, 'the gems stay revealed for about one second');
  const safeSectors = new Set<number>(), zombieSectors = new Set<number>();
  for (const actor of demo.actors) {
    const sector = Math.floor((Math.atan2(actor.z, actor.x - demo.gate.center[0]) - demo.angle + Math.PI / 4 + Math.PI * 2) / (Math.PI / 2)) % 4;
    (actor.zombie ? zombieSectors : safeSectors).add(sector);
    assert.equal(actor.state, 'walking', 'the isolated cast grants no actual rescue');
  }
  assert.equal(safeSectors.size, 1);
  assert.equal(zombieSectors.size, 1);
  assert.notDeepEqual(safeSectors, zombieSectors, 'a blade separates the two groups');
  demo.reset();
  assert.equal(demo.complete, false);
  assert.equal(demo.gemReveal, 0);
  assert.ok(demo.angle === 0);
});

test('pausing and reduced motion retain the briefing completion gate', () => {
  const demo = new RescueDemo();
  demo.update(0);
  assert.equal(demo.time, 0);
  const snapshots = new Set<string>();
  while (!demo.complete) {
    demo.update(1 / 60, true);
    snapshots.add(JSON.stringify([demo.angle, ...demo.actors.map(actor => [actor.x, actor.z])]));
  }
  assert.ok(snapshots.size <= 4, 'reduced motion presents still storyboard poses');
  assert.equal(demo.gemPocket, 1);
  demo.reset();
  assert.equal(demo.complete, false);
});
