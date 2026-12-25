import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { Gate } from '../../src/game/Gate';
import { RescueBestReward, RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { rescueBodyRadius, rescueMouthHalfAngle } from '../../src/game/minigame/RescueTraffic';
import { regressionRescueLayout as rescueLayout } from './fixtures/rescue-regression-layouts';
import settings from '../../src/game/preferred.json';

const dt = 1 / 120;
const safeTurns = [[1, 1], [0, 1], [1, 1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1], [1, 1]];
function advance(puzzle: RescuePuzzle, seconds = 4) {
  for (let i = 0; i < seconds / dt; i++) puzzle.update(dt);
}
function turn(puzzle: RescuePuzzle, wheel: number, direction: number) {
  const target = puzzle.wheels[wheel].angle + direction * Math.PI / 2;
  assert.ok(puzzle.beginDrag(wheel));
  for (let i = 0; i < 1000 && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-8; i++) {
    const arc = Math.sign(target - puzzle.wheels[wheel].angle) * Math.min(.01, Math.abs(target - puzzle.wheels[wheel].angle));
    puzzle.drag(arc * puzzle.crank.gearRatio, dt); puzzle.update(dt);
  }
  puzzle.endDrag(); advance(puzzle);
}
function play(actions = safeTurns) {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle);
  for (const [wheel, direction] of actions) turn(puzzle, wheel, direction);
  return puzzle;
}

test('the continuous doors can rescue everybody while zombies stay in a side compartment', () => {
  const puzzle = play();
  assert.equal(puzzle.moveCount, safeTurns.length);
  assert.equal(puzzle.rescued, 12); assert.equal(puzzle.lost, 0);
  assert.ok(puzzle.finished);
  assert.ok(puzzle.zombies.every(actor => actor.area === 'wheel' && actor.wheel === 1));
  assert.equal(puzzle.reward.compareTo(new BigNumber('12')), 0);
});

test('turning the loading wheel before clearing the receiving entrance loses its people', () => {
  const puzzle = play([[0, 1]]);
  assert.equal(puzzle.lost, 4); assert.equal(puzzle.rescued, 0);
});

test('turning backwards lets zombies leave through the source mouth and reach waiting people', () => {
  const puzzle = play([[0, -1]]); advance(puzzle, 5);
  assert.ok(puzzle.lost > 0);
  assert.ok(puzzle.zombies.some(actor => actor.area === 'people'));
});

test('survivors already in the blue rescue area stay safe after zombies reach the exit', () => {
  const puzzle = play([[1, 1], [0, 1], [1, 1], [0, 1], [1, 1], [1, 1]]);
  assert.equal(puzzle.rescued, 4);
  assert.ok(puzzle.zombies.some(actor => actor.area === 'exit'));
  turn(puzzle, 0, 1); turn(puzzle, 1, 1); turn(puzzle, 1, 1); advance(puzzle);
  assert.equal(puzzle.rescued, 4); assert.ok(puzzle.lost > 0);
});

test('door input stays available while people enter and walk between rooms', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); puzzle.update(dt);
  assert.ok(puzzle.actors.some(actor => actor.moving));
  assert.ok(puzzle.beginDrag(1));
  const person = puzzle.survivors[0], x = person.x, z = person.z;
  for (let i = 0; i < 30; i++) { puzzle.drag(.01, dt); puzzle.update(dt); }
  assert.ok(Math.hypot(person.x - x, person.z - z) > .2);
  puzzle.endDrag();
  assert.ok(puzzle.beginDrag(0), 'The other door is immediately available; there is no transfer lock');
});

test('people start leaving an exposed mouth while its door is still turning and the pointer is held', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle);
  assert.ok(puzzle.beginDrag(1));
  let leftWhileTurning = false, movedOutsideWhileTurning = false;
  let outsideX = 0, outsideZ = 0;
  for (let i = 0; i < 600 && puzzle.wheels[1].angle < Math.PI; i++) {
    puzzle.drag(.005 * puzzle.crank.gearRatio, dt); puzzle.update(dt);
    const person = puzzle.survivors.find(actor => actor.area === 'exit');
    if (person && puzzle.angularSpeed > 0) {
      if (leftWhileTurning && Math.hypot(person.x - outsideX, person.z - outsideZ) > .02) movedOutsideWhileTurning = true;
      outsideX = person.x; outsideZ = person.z; leftWhileTurning = true;
    }
  }
  assert.ok(leftWhileTurning && movedOutsideWhileTurning);
  assert.ok(puzzle.wheels[1].angle <= Math.PI + .006);
  puzzle.endDrag();
});

test('one held drag can pass several compartments without snapping or waiting for walking', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle); puzzle.beginDrag(1);
  for (let i = 0; i < 400; i++) { puzzle.drag(.01 * puzzle.crank.gearRatio, dt); puzzle.update(dt); }
  assert.ok(puzzle.wheels[1].angle > Math.PI);
  puzzle.endDrag();
  const angle = puzzle.wheels[1].angle;
  advance(puzzle, .2);
  assert.equal(puzzle.wheels[1].angle, angle, 'A stock hand-driven door stops where released, with no quarter-turn snap');
});

test('ending a drag discards pending input without rewinding characters or completed rotation', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle); puzzle.beginDrag(1);
  for (let i = 0; i < 40; i++) { puzzle.drag(.03, dt); puzzle.update(dt); }
  const angle = puzzle.wheels[1].angle;
  puzzle.drag(1, .05); puzzle.endDrag(); advance(puzzle, .2);
  assert.equal(puzzle.wheels[1].angle, angle);
  assert.ok(angle > 0 && angle < Math.PI / 2);
  assert.ok(puzzle.beginDrag(0));
});

test('a stationary tap does not turn a door and zero-time updates do not advance people', () => {
  const puzzle = new RescuePuzzle(rescueLayout());
  puzzle.beginDrag(0); puzzle.endDrag();
  const x = puzzle.survivors[0].x, z = puzzle.survivors[0].z;
  puzzle.update(0);
  assert.equal(puzzle.survivors[0].x, x); assert.equal(puzzle.survivors[0].z, z);
  advance(puzzle);
  assert.equal(puzzle.wheels[0].angle, 0);
  assert.equal(puzzle.moveCount, 0);
});

test('a drag counts once at 22.5 degrees of actual displacement in either direction', () => {
  const puzzle = new RescuePuzzle(rescueLayout());
  function rotate(steps: number) {
    for (let i = 0; i < Math.abs(steps); i++) {
      puzzle.drag(Math.sign(steps) * .01 * puzzle.crank.gearRatio, dt);
      puzzle.update(dt);
    }
  }
  assert.ok(puzzle.beginDrag(1));
  rotate(30); rotate(-30);
  puzzle.drag(Math.PI, .05); puzzle.endDrag();
  puzzle.update(dt);
  assert.equal(puzzle.moveCount, 0, 'jitter and discarded input do not count');
  for (const direction of [1, -1]) {
    const before = puzzle.moveCount;
    assert.ok(puzzle.beginDrag(1));
    rotate(direction * 39);
    assert.equal(puzzle.moveCount, before);
    rotate(direction);
    assert.equal(puzzle.moveCount, before + 1, 'movement counts while the pointer is held');
    rotate(direction * 60); rotate(-direction * 160);
    puzzle.endDrag();
    assert.equal(puzzle.moveCount, before + 1, 'continuing and reversing are still the same move');
  }
});

test('puzzle dragging retains the campaign hand sensitivity without momentum', () => {
  const gate = new Gate();
  gate.apply(settings);
  gate.setUpgrades({ gear: 4, motor: 0, blade: 0, size: 0, flywheel: 0 }, settings, true);
  const puzzle = new RescuePuzzle(rescueLayout(), gate.handCrankSettings());
  const start = gate.angle;
  puzzle.beginDrag(1);
  try {
    for (let i = 0; i < 720; i++) {
      if (i < 240) { const input = i % 15 < 8 ? .025 : .08; gate.crank(input, dt); puzzle.drag(input, dt); }
      if (i === 240) puzzle.endDrag();
      gate.update(dt, 0); puzzle.update(dt);
      assert.ok(Math.abs(puzzle.wheels[1].angle - (gate.angle - start)) < 1e-8);
      assert.ok(Math.abs(puzzle.wheels[1].angularSpeed - gate.angularSpeed) < 1e-8);
    }
    assert.equal(puzzle.rotating, false);
  } finally { gate.dispose(); }
});

for (const flywheel of [0, 1]) test(`puzzle doors stop on release even with campaign flywheel ${flywheel}`, () => {
  const gate = new Gate();
  gate.apply(settings);
  gate.setUpgrades({ gear: 4, motor: 0, blade: 0, size: 0, flywheel }, settings, true);
  try {
    for (const direction of [-1, 1]) {
      const puzzle = new RescuePuzzle(rescueLayout(), gate.handCrankSettings());
      puzzle.beginDrag(1);
      puzzle.drag(direction * .08, .05); puzzle.update(dt);
      const angle = puzzle.wheels[1].angle;
      assert.ok(angle * direction > 0);
      puzzle.endDrag();
      assert.equal(puzzle.angularSpeed, 0, 'release immediately stops rotation and sound');
      advance(puzzle, 1);
      assert.equal(puzzle.wheels[1].angle, angle, 'buffered input cannot move a released door');
      assert.equal(puzzle.rotating, false);
    }
  } finally { gate.dispose(); }
});

test('holding still stops a puzzle door and reversing the drag has no stored momentum', () => {
  const gate = new Gate();
  gate.apply(settings);
  gate.setUpgrades({ gear: 4, motor: 0, blade: 0, size: 0, flywheel: 1 }, settings, true);
  try {
    const puzzle = new RescuePuzzle(rescueLayout(), gate.handCrankSettings());
    puzzle.beginDrag(1);
    for (let i = 0; i < 30; i++) { puzzle.drag(.025, dt); puzzle.update(dt); }
    const angle = puzzle.wheels[1].angle;
    advance(puzzle, .5);
    assert.equal(puzzle.wheels[1].angle, angle);
    assert.equal(puzzle.angularSpeed, 0);
    puzzle.drag(-.025, dt); puzzle.update(dt);
    assert.ok(puzzle.wheels[1].angle < angle);
    assert.ok(puzzle.wheels[1].angularSpeed < 0);
  } finally { gate.dispose(); }
});

test('fast swipes keep seated people between blades and inside the surround except at an open mouth', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle);
  for (let pass = 0; pass < 6; pass++) {
    puzzle.beginDrag(pass % 2);
    for (let i = 0; i < 90; i++) {
      puzzle.drag((pass % 3 ? 1 : -1) * .4, dt); puzzle.update(dt);
      for (const person of puzzle.actors) {
        if (person.state !== 'walking' || person.motion !== 'riding') continue;
        const wheel = puzzle.layout.wheels[person.wheel], angle = puzzle.wheels[person.wheel].angle;
        const a = Math.atan2(person.x - wheel.center[0], wheel.center[1] - person.z);
        const local = Math.atan2(Math.sin(a - angle - person.pocket * Math.PI / 2), Math.cos(a - angle - person.pocket * Math.PI / 2));
        assert.ok(Math.abs(local) <= Math.PI / 4 - Math.asin((rescueBodyRadius + .29 / 2) / person.radial) + .001);
        if (person.radial > wheel.radius - rescueBodyRadius) assert.ok(wheel.ports.some(port =>
          Math.abs(Math.atan2(Math.sin(a - port * Math.PI / 2), Math.cos(a - port * Math.PI / 2))) < rescueMouthHalfAngle));
      }
    }
    puzzle.endDrag(); advance(puzzle, .5);
  }
});

test('finished attempts reject input and rewards remain exact across retries', () => {
  const perfect = play(), partial = play([[1, 1], [1, 1]]);
  partial.finish(); assert.ok(partial.finished);
  assert.equal(partial.beginDrag(0), false);
  const best = new RescueBestReward();
  best.record(partial); best.record(perfect); best.record(perfect); best.record(partial);
  assert.equal(best.amount.compareTo(new BigNumber('12')), 0);
  const large = new RescuePuzzle({ ...rescueLayout(), rewardPerSurvivor: '1000000000000000000000000' });
  advance(large); turn(large, 1, 1); turn(large, 1, 1);
  assert.equal(large.reward.compareTo(new BigNumber('4000000000000000000000000')), 0);
});

test('rescued people occupy distinct places inside the blue safe area', () => {
  const puzzle = play(); advance(puzzle);
  const [x, z] = puzzle.layout.exit;
  for (let i = 0; i < puzzle.survivors.length; i++) {
    const person = puzzle.survivors[i];
    assert.equal(person.fade, 1); assert.equal(person.celebration, 0);
    assert.ok(Math.hypot(person.x - x, person.z - z) < puzzle.layout.safeRadius);
    for (let j = 0; j < i; j++) assert.ok(Math.hypot(person.x - puzzle.survivors[j].x, person.z - puzzle.survivors[j].z) > .4);
  }
});

test('invalid geometry and input reject cleanly without corrupting a running attempt', () => {
  assert.throws(() => new RescuePuzzle({ ...rescueLayout(), wheels: [] }));
  assert.throws(() => new RescuePuzzle({ ...rescueLayout(), walkSpeed: 0 }));
  assert.throws(() => new RescuePuzzle({ ...rescueLayout(), rewardPerSurvivor: 'bad' }));
  assert.throws(() => new RescuePuzzle({ ...rescueLayout(), rooms: rescueLayout().rooms.map(room => room.kind === 'zombies' ? { ...room, count: 5 } : room) }));
  const puzzle = new RescuePuzzle(rescueLayout());
  assert.equal(puzzle.beginDrag(-1), false); assert.equal(puzzle.beginDrag(2), false);
  puzzle.beginDrag(0); puzzle.drag(NaN, dt); puzzle.drag(1, Infinity); puzzle.update(dt);
  assert.equal(puzzle.wheels[0].angle, 0);
});

test('people retain shoulder spacing through admission, moving compartments, corridors and rescue', () => {
  const puzzle = new RescuePuzzle(rescueLayout());
  const step = () => {
    puzzle.update(dt);
    for (let i = 0; i < puzzle.actors.length; i++) {
      const a = puzzle.actors[i];
      if (a.state === 'lost') continue;
      for (let j = i + 1; j < puzzle.actors.length; j++) {
        const b = puzzle.actors[j];
        if (b.state === 'lost') continue;
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= .54,
          `Bodies ${i}/${j} overlapped in ${a.area}/${b.area}`);
      }
    }
  };
  for (let i = 0; i < 480; i++) step();
  for (const [wheel, direction] of safeTurns) {
    const target = puzzle.wheels[wheel].angle + direction * Math.PI / 2;
    puzzle.beginDrag(wheel);
    for (let i = 0; i < 1000 && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-8; i++) {
      puzzle.drag(Math.sign(target - puzzle.wheels[wheel].angle) * Math.min(.01, Math.abs(target - puzzle.wheels[wheel].angle)) * puzzle.crank.gearRatio, dt);
      step();
    }
    puzzle.endDrag();
    for (let i = 0; i < 480; i++) step();
  }
  assert.equal(puzzle.rescued, 12);
});

test('a partially exposed compartment spreads its four occupants and comes to a quiet rest', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle); puzzle.beginDrag(1);
  for (let i = 0; i < 238; i++) { puzzle.drag(.01 * puzzle.crank.gearRatio, dt); puzzle.update(dt); }
  puzzle.endDrag(); advance(puzzle, 3);
  const group = puzzle.survivors.slice(8);
  const positions = group.map(actor => [actor.x, actor.z]);
  advance(puzzle, 2);
  for (let i = 0; i < group.length; i++) {
    const actor = group[i];
    assert.ok(Math.hypot(actor.x - positions[i][0], actor.z - positions[i][1]) < .001);
    assert.equal(actor.gaitSpeed, 0);
    for (let j = i + 1; j < group.length; j++) assert.ok(Math.hypot(actor.x - group[j].x, actor.z - group[j].z) > .54);
  }
});

test('sampled drags blend walking speed instead of toggling a full-strength gait on every input sample', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle, 8); puzzle.beginDrag(1);
  const person = puzzle.survivors[8];
  let previous = 0;
  for (let i = 0; i < 240; i++) {
    if (i % 5 === 0) puzzle.drag(.01 * puzzle.crank.gearRatio, dt);
    puzzle.update(dt);
    assert.ok(Math.abs(person.gaitSpeed - previous) < .35);
    if (i > 30) assert.ok(person.gaitSpeed > .08, 'The animation stays continuous between pointer samples');
    previous = person.gaitSpeed;
  }
  puzzle.endDrag(); advance(puzzle, 2);
  assert.equal(person.gaitSpeed, 0);
});

test('reversing at a narrow opening keeps neighbours separate without body-sized position jumps', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle); puzzle.beginDrag(1);
  for (let i = 0; i < 238; i++) { puzzle.drag(.01 * puzzle.crank.gearRatio, dt); puzzle.update(dt); }
  const group = puzzle.survivors.slice(8);
  for (let i = 0; i < 1200; i++) {
    const angle = 2.38 + .16 * Math.sin(i * dt * 6);
    puzzle.drag((angle - puzzle.wheels[1].angle) * puzzle.crank.gearRatio, dt); puzzle.update(dt);
    for (let j = 0; j < group.length; j++) {
      const person = group[j];
      assert.ok(Math.hypot(person.x - person.previousX, person.z - person.previousZ) < rescueBodyRadius * .8);
      for (let k = j + 1; k < group.length; k++)
        assert.ok(Math.hypot(person.x - group[k].x, person.z - group[k].z) > .54);
    }
  }
});

test('a zombie closes to contact, bites once, and lets the victim fall before fading', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle); puzzle.beginDrag(0);
  let person;
  for (let i = 0; i < 600 && !person; i++) {
    puzzle.drag(.01 * puzzle.crank.gearRatio, dt); puzzle.update(dt);
    person = puzzle.survivors.find(actor => actor.motion === 'bitten');
  }
  puzzle.endDrag();
  assert.ok(person, 'An unsafe turn produces a visible encounter');
  const attacker = puzzle.zombies.find(actor => actor.partner === person);
  assert.ok(attacker);
  assert.ok(Math.hypot(attacker.x - person.x, attacker.z - person.z) < .63);
  assert.equal(person.state, 'walking', 'The anticipation precedes the bite');
  assert.equal(person.fade, 1);
  const victims = puzzle.zombies.flatMap(actor => actor.partner ? [actor.partner] : []);
  assert.equal(new Set(victims).size, victims.length, 'Each attacker has a different victim');
  advance(puzzle, .2); assert.equal(person.state, 'walking');
  advance(puzzle, .2); assert.equal(person.state, 'lost'); assert.equal(person.fade, 1);
  advance(puzzle, .55); assert.equal(person.fade, 1, 'The body stays visible through the fall');
  advance(puzzle, .3); assert.ok(person.fade > 0 && person.fade < 1);
  advance(puzzle, .5); assert.equal(person.fade, 0);
  advance(puzzle, 3);
  const lost = puzzle.lost;
  advance(puzzle, 2); assert.equal(puzzle.lost, lost, 'An animation never counts the same loss twice');
});

test('safe-circle entry grants a reward once while the survivor continues to a separate place', () => {
  const puzzle = new RescuePuzzle(rescueLayout()); advance(puzzle); puzzle.beginDrag(1);
  let person;
  for (let i = 0; i < 800 && !person; i++) {
    if (puzzle.wheels[1].angle < Math.PI) puzzle.drag(.01 * puzzle.crank.gearRatio, dt);
    puzzle.update(dt);
    person = puzzle.survivors.find(actor => actor.state === 'rescued');
  }
  puzzle.endDrag(); assert.ok(person);
  assert.equal(person.motion, 'walking');
  assert.ok(Math.hypot(person.x - puzzle.layout.exit[0], person.z - puzzle.layout.exit[1]) < puzzle.layout.safeRadius);
  const x = person.x, z = person.z;
  advance(puzzle);
  assert.equal(person.motion, 'safe');
  assert.ok(Math.hypot(person.x - x, person.z - z) > .2);
  assert.equal(puzzle.reward.compareTo(new BigNumber(String(puzzle.rescued)).mul(puzzle.rewardPerSurvivor)), 0);
});
