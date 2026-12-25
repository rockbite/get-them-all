import assert from 'node:assert/strict';
import test from 'node:test';
import { RescueGlassDoorDemo, glassDoorBeats, glassDoorDemoZ } from '../../src/game/minigame/RescueGlassDoorDemo';

test('the glass door lesson lets zombies through, holds people, sends the zombies away and then frees the people', () => {
  for (const reduced of [false, true]) {
    const demo = new RescueGlassDoorDemo(), order: string[] = [], { door } = demo;
    const note = (step: string) => { if (!order.includes(step)) order.push(step); };
    const people = demo.actors.filter(actor => !actor.zombie), zombies = demo.actors.filter(actor => actor.zombie);
    while (!demo.complete) {
      demo.update(1 / 60, reduced);
      for (const actor of demo.actors) {
        assert.ok(actor.phase >= 0 && actor.phase < Math.PI * 2);
        // Nothing walks through panes that are still in the way.
        if (Math.abs(actor.z - glassDoorDemoZ) < .3) assert.equal(door.slide, 1);
      }
      if (demo.moment >= glassDoorBeats.shut) assert.ok(people.every(person => person.z > glassDoorDemoZ + .5), 'the glass closes behind everyone');
      else if (!door.opened) assert.ok(people.every(person => person.z < glassDoorDemoZ - .5), 'nobody passes closed glass');
      else assert.ok(zombies.every(zombie => zombie.x > 2.5), 'the glass opens once the zombies are gone');
      if (zombies.every(zombie => zombie.z > glassDoorDemoZ) && !door.slide) note('closed behind them');
      if (people[0].motion === 'pounding') note('held');
      if (zombies.every(zombie => zombie.x > 2.5)) note('sent away');
      if (door.opened) note('tapped');
      if (order.includes('tapped') && !door.opened && !door.slide) note('closed again');
      if (people.every(person => person.z > 3.2)) note('rescued');
    }
    assert.deepEqual(order, ['closed behind them', 'held', 'sent away', 'tapped', 'closed again', 'rescued']);
    demo.reset();
    assert.equal(door.opened, false); assert.equal(demo.time, 0); assert.equal(Math.abs(demo.angle), 0);
  }
});

test('the tap holds the picture for a moment and the lesson always finishes', () => {
  const demo = new RescueGlassDoorDemo();
  let frames = 0, held = 0;
  while (!demo.complete && frames < 2000) {
    const before = demo.time; demo.update(1 / 60); frames++;
    if (demo.time === before) { held++; assert.equal(demo.time, glassDoorBeats.tap); }
  }
  assert.ok(held >= 3 && held <= 8, `${held}`);
  assert.ok(frames / 60 < glassDoorBeats.end + .3);
});
