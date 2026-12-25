import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { regressionRescueLayout as rescueLayout } from './fixtures/rescue-regression-layouts';
import { rescueLayouts } from '../../src/game/minigame/RescueLayout';
import { RescueRoomNavigation } from '../../src/game/minigame/RescueRoomNavigation';
import { rescueRoomWalls } from '../../src/game/minigame/RescueRoomWalls';
import { referenceSettings } from '../../src/game/settings';
import { registerRescueCheats } from '../../src/debug/RescueCheats';
import { CheatCommandRegistry } from '../../src/debug/CheatCommandRegistry';

const dt = 1 / 120;
const safeTurns = [[0, -1], [1, 1], [2, 1], [0, -1], [2, -1], [2, -1], [0, -1], [2, 1], [2, 1],
  [1, 1], [2, -1], [2, -1], [1, 1], [2, 1], [2, 1]];
function advance(puzzle: RescuePuzzle, step = () => puzzle.update(dt)) {
  for (let i = 0; i < 6 / dt; i++) step();
}
function turn(puzzle: RescuePuzzle, wheel: number, direction: number, step = () => puzzle.update(dt)) {
  const target = puzzle.wheels[wheel].angle + direction * Math.PI / 2;
  assert.ok(puzzle.beginDrag(wheel));
  for (let i = 0; i < 1000 && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-8; i++) {
    puzzle.drag(Math.sign(target - puzzle.wheels[wheel].angle) * Math.min(.01, Math.abs(target - puzzle.wheels[wheel].angle)) * puzzle.crank.gearRatio, dt);
    step();
  }
  puzzle.endDrag(); advance(puzzle, step);
}

test('numbered puzzle entries have independent state and both mirrored zombie mouths admit their occupants', () => {
  assert.deepEqual(rescueLayouts.slice(0, 3).map(layout => layout.id), [1, 2, 3]);
  const first = new RescuePuzzle(rescueLayout(1)), second = new RescuePuzzle(rescueLayout(2));
  assert.equal(first.wheels.length, 2); assert.equal(second.wheels.length, 3);
  assert.equal(second.survivors.filter(person => person.room === 0).length, 6);
  assert.equal(second.survivors.filter(person => person.room === 1).length, 6);
  advance(second);
  assert.ok(second.zombies.every(zombie => zombie.area === 'wheel'));
  assert.equal(second.zombies.filter(zombie => zombie.wheel === 0).length, 2);
  assert.equal(second.zombies.filter(zombie => zombie.wheel === 1).length, 2);
  turn(second, 0, -1);
  assert.equal(first.wheels[0].angle, 0);
  assert.throws(() => rescueLayout(9999), /Unknown rescue puzzle/);
});

test('Crossroads can rescue all twelve through the merged passage while keeping bodies separate', () => {
  const puzzle = new RescuePuzzle(rescueLayout(2));
  let minimum = Infinity;
  const step = () => {
    puzzle.update(dt);
    for (let i = 0; i < puzzle.actors.length; i++) for (let j = 0; j < i; j++) {
      const a = puzzle.actors[i], b = puzzle.actors[j];
      if (a.state !== 'lost' && b.state !== 'lost') minimum = Math.min(minimum, Math.hypot(a.x - b.x, a.z - b.z));
    }
  };
  advance(puzzle, step);
  for (const [wheel, direction] of safeTurns) turn(puzzle, wheel, direction, step);
  assert.equal(puzzle.rescued, 12); assert.equal(puzzle.lost, 0); assert.ok(puzzle.finished);
  assert.equal(puzzle.reward.compareTo(new BigNumber('12')), 0);
  assert.ok(minimum > .53, `Minimum shoulder distance: ${minimum}`);
  assert.ok(puzzle.zombies.every(zombie => zombie.area === 'wheel' && zombie.wheel === 2));
});

for (const [wheel, direction] of [[0, 1], [1, -1]]) test(`an unsafe turn on branch ${wheel} exposes only its own waiting survivors`, () => {
  const puzzle = new RescuePuzzle(rescueLayout(2)); advance(puzzle);
  turn(puzzle, wheel, direction); advance(puzzle);
  assert.ok(puzzle.lost > 0);
  assert.ok(puzzle.survivors.filter(person => person.room === 1 - wheel).every(person => person.state === 'walking'));
});

test('pursuit between branches takes the shared passage instead of crossing the central wall', () => {
  const room = rescueLayout(2).rooms[2], nav = new RescueRoomNavigation(room), point = { x: -3.25, z: 1 };
  let passedJunction = false;
  for (let i = 0; i < 1000 && Math.hypot(point.x - 3.25, point.z - 1) > .01; i++) {
    nav.toward(point.x, point.z, 3.25, 1);
    const distance = Math.hypot(nav.x - point.x, nav.z - point.z), share = Math.min(1, .04 / distance);
    point.x += (nav.x - point.x) * share; point.z += (nav.z - point.z) * share;
    nav.constrain(point);
    if (Math.abs(point.x) < 1) { assert.ok(point.z > 2.6); passedJunction = true; }
  }
  assert.ok(passedJunction); assert.ok(Math.hypot(point.x - 3.25, point.z - 1) < .01);
});

test('numbered cheats launch the matching puzzle and reject unknown ids before opening', () => {
  const registry = new CheatCommandRegistry(), opened: number[] = [], errors: string[] = [];
  const context = { print: (message: string) => errors.push(message), resetSave() {}, toggleFpsOverlay: () => false };
  registerRescueCheats(registry, id => opened.push(id));
  assert.ok(registry.list().every(command => !command.button));
  registry.execute('mini', ['2'], context); registry.execute('mini1', [], context);
  assert.deepEqual(opened, [2, 1]);
  registry.execute('mini', ['9999'], context); registry.execute('mini2', ['1'], context);
  assert.equal(errors.length, 2); assert.equal(opened.length, 2);
});

test('broken mouth connections and cyclic room routes are rejected when loading', () => {
  const layout = rescueLayout(2);
  assert.throws(() => new RescuePuzzle({ ...layout, rooms: layout.rooms.slice(0, -1) }), /mouth/);
  assert.throws(() => new RescuePuzzle({ ...layout, wheels: layout.wheels.map((wheel, i) => ({ ...wheel, nextRoom: i === 1 ? -1 : 2 })) }), /Cyclic/);
});

test('wall merging retains both sides of a passage when aligned mouths differ by floating-point roundoff', () => {
  const layout = rescueLayout(1), room = layout.rooms.find(room => room.kind === 'holding')!;
  const bounds = room.floor[0], z = (bounds[1] + bounds[3]) / 2;
  const walls = rescueRoomWalls(layout, referenceSettings);
  for (const x of [bounds[0], bounds[2]]) assert.ok(walls.some(wall =>
    Math.abs(wall.angle - Math.PI / 2) < 1e-6 && Math.abs(wall.x - x) < 1e-6
    && wall.z <= z && wall.z + wall.length >= z), 'An open doorway must not erase another wall on the same line');
});
