import assert from 'node:assert/strict';
import test from 'node:test';
import { rescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';

function simulation(puzzle: RescuePuzzle, dt: number) {
  const step = () => {
    puzzle.update(dt);
    for (let i = 0; i < puzzle.actors.length; i++) {
      const a = puzzle.actors[i];
      if (a.state === 'lost') continue;
      for (let j = i + 1; j < puzzle.actors.length; j++) {
        const b = puzzle.actors[j];
        if (b.state === 'lost') continue;
        // Separate compartments are separated by the blade itself.
        if (a.area === 'wheel' && b.area === 'wheel' && a.wheel === b.wheel && a.pocket !== b.pocket) continue;
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= .54, `Bodies ${i}/${j} overlap`);
      }
    }
  };
  return {
    wait(seconds: number) { for (let i = 0; i < Math.round(seconds / dt); i++) step(); },
    turn(wheel: number, delta: number, speed = 1.2) {
      const target = puzzle.wheels[wheel].angle + delta;
      assert.ok(puzzle.beginDrag(wheel));
      for (let i = 0; i < 10 / dt && !puzzle.finished && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-8; i++) {
        const remaining = target - puzzle.wheels[wheel].angle;
        puzzle.drag(Math.sign(remaining) * Math.min(speed * dt, Math.abs(remaining)) * puzzle.crank.gearRatio, dt);
        step();
      }
      puzzle.endDrag();
      assert.ok(puzzle.finished || Math.abs(target - puzzle.wheels[wheel].angle) < 1e-8);
    },
  };
}

for (const fps of [30, 60, 120]) for (const speed of [1.2, 1.6, 2]) test(`crowded corridor at ${fps} fps and drag speed ${speed} does not deadlock`, () => {
  const puzzle = new RescuePuzzle(rescueLayout(1)), sim = simulation(puzzle, 1 / fps);
  // Reproduce the clip: release both upper groups before clearing the lower entrance.
  sim.wait(1);
  sim.turn(0, -Math.PI * 1.5, 2.4);
  sim.wait(.8);
  sim.turn(1, -Math.PI, speed);
  const angle = puzzle.wheels[1].angle;
  sim.wait(30);
  assert.equal(puzzle.wheels[1].angle, angle, 'The queue clears without another drag');
  const waiting = puzzle.survivors.filter(actor => actor.state === 'walking' && actor.area === 'holding');
  assert.ok(waiting.length > 0, 'The test retains backpressure at the entrance');
  assert.ok(waiting.every(actor => actor.motion === 'queue'), 'No follower stays walking towards an occupied endpoint');
  const pocket = waiting[0].queuePort * Math.PI / 2 - angle;
  const index = (Math.round(pocket / (Math.PI / 2)) % 4 + 4) % 4;
  const inside = puzzle.survivors.filter(actor => actor.state === 'walking' && actor.area === 'wheel'
    && actor.wheel === 1 && actor.pocket === index);
  assert.equal(inside.length, puzzle.layout.capacity, 'All accessible compartment places fill');
});

test('corridor handoff respects closed blades and full compartments, then drains when space opens', () => {
  const layout = structuredClone(rescueLayout(1));
  // Isolate traffic from combat, keeping the real source, corridor and doors.
  for (const room of layout.rooms) if (room.kind !== 'people') room.count = 0;
  const puzzle = new RescuePuzzle(layout), sim = simulation(puzzle, 1 / 60);
  sim.turn(1, Math.PI / 4);
  sim.wait(1);
  sim.turn(0, -Math.PI * 1.5, 2.4);
  sim.wait(10);
  assert.ok(puzzle.survivors.every(actor => actor.area === 'holding' && actor.motion === 'queue'),
    'Characters wait outside the closed door');
  sim.turn(1, -Math.PI / 4);
  sim.wait(10);
  assert.equal(puzzle.survivors.filter(actor => actor.area === 'wheel' && actor.wheel === 1).length, layout.capacity);
  assert.equal(puzzle.survivors.filter(actor => actor.area === 'holding').length, 4);
  sim.turn(1, -Math.PI);
  sim.wait(10);
  assert.equal(puzzle.rescued, 4);
  assert.equal(puzzle.survivors.filter(actor => actor.area === 'wheel' && actor.wheel === 1).length, layout.capacity);
  sim.turn(1, -Math.PI);
  sim.wait(10);
  assert.equal(puzzle.rescued, puzzle.survivors.length);
  assert.equal(puzzle.lost, 0);
});

for (const fps of [30, 60, 120]) test(`a fast rotating door cannot strand followers at a passed mouth waypoint (${fps} fps)`, () => {
  const layout = structuredClone(rescueLayout(1));
  for (const room of layout.rooms) if (room.kind === 'zombies') room.count = 0;
  // The live game inherits the campaign door rating, including upgraded, faster doors.
  const puzzle = new RescuePuzzle(layout, { gearRatio: 1, rating: 12 }), sim = simulation(puzzle, 1 / fps);
  sim.wait(1);
  sim.turn(0, -6.49, 10.68);
  sim.wait(1.35);
  sim.turn(0, -3.26, 5.78);
  sim.wait(20);
  const upperAngle = puzzle.wheels[0].angle;
  // Previously the leader walked backwards to z=-5 while the follower pushed forwards.
  // Both stayed at the upper mouth forever, even after making room in the lower door.
  assert.ok(puzzle.survivors.slice(4, 8).every(actor => actor.area === 'holding' && actor.motion === 'queue'),
    'All four released survivors clear the upper mouth and join the lower queue');
  sim.turn(1, -Math.PI, 1.2);
  sim.wait(10);
  assert.equal(puzzle.rescued, 4);
  assert.ok(puzzle.survivors.slice(4, 8).every(actor => actor.area === 'wheel' && actor.wheel === 1),
    'The waiting survivors fill the newly exposed compartment');
  assert.equal(puzzle.wheels[0].angle, upperAngle, 'The upper door needs no extra nudge');
});
