import assert from 'node:assert/strict';
import test from 'node:test';
import { rescueLayouts } from '../../src/game/minigame/RescueLayout';
import { RescueVipDemo, vipBeats } from '../../src/game/minigame/RescueVipDemo';

test('the VIP lesson rescues one red hat at full price while the other waits inside and loses gems', () => {
  for (const reduced of [false, true]) {
    const demo = new RescueVipDemo(), paid: number[] = [], amounts = new Set<number>();
    while (!demo.complete) {
      demo.update(1 / 60, reduced);
      amounts.add(demo.reward.amount);
      assert.ok(demo.reward.fill >= 0 && demo.reward.fill <= 1);
      for (const actor of demo.actors) {
        assert.ok(actor.phase >= 0 && actor.phase < Math.PI * 2, 'walk phases must stay inside the shared baked animation atlas');
        assert.equal(actor.state, 'walking', 'the isolated cast grants no actual rescue');
        assert.ok([actor.x, actor.z, actor.yaw].every(Number.isFinite));
      }
      vipBeats.safe.forEach((at, i) => { if (demo.moment >= at) paid[i] ??= demo.gems(i); });
      // Between the two turns the second red hat stays aboard, beside the exit it cannot reach yet.
      if (demo.moment > vipBeats.safe[0] && demo.moment < vipBeats.turns[1]) {
        assert.ok(demo.actors[0].z > 2.5); assert.ok(demo.actors[1].z < 0);
      }
    }
    assert.deepEqual(paid, [5, 0]);
    if (!reduced) assert.deepEqual([...amounts], [5, 4, 3, 2, 1, 0]);
    demo.reset();
    assert.equal(demo.complete, false); assert.equal(demo.reward.amount, 5); assert.equal(demo.angle, 0);
  }
});

test('the people of the VIP lesson never overlap', () => {
  const demo = new RescueVipDemo();
  while (!demo.complete) {
    demo.update(1 / 60);
    for (let i = 0; i < demo.actors.length; i++) for (let j = i + 1; j < demo.actors.length; j++) {
      const a = demo.actors[i], b = demo.actors[j];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > .65, `people ${i} and ${j} at ${demo.time.toFixed(2)}`);
    }
  }
});

test('the VIP lesson quotes the prices of the first level that has them', () => {
  const layout = rescueLayouts.find(level => level.vipReward)!;
  assert.equal(layout.vipReward!.most, String(new RescueVipDemo().reward.amount));
  assert.equal(layout.vipReward!.least, '0');
});

test('reduced motion shows the VIP lesson as a few still pictures', () => {
  const demo = new RescueVipDemo(), pictures = new Set<string>();
  while (!demo.complete) {
    demo.update(1 / 60, true);
    pictures.add(JSON.stringify([demo.moment, demo.angle, demo.camera, demo.hats, demo.actors.map(actor => [actor.x, actor.z])]));
  }
  assert.ok(pictures.size <= 4);
});
