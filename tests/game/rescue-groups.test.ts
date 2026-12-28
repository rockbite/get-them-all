import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { rescueLayout, rescueLayouts, rescueMaximumReward, rescueMinimumReward, validateRescueLayout,
  type RescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle, rescueTimerDelay } from '../../src/game/minigame/RescuePuzzle';
import { rescueFlowPaths } from '../../src/game/minigame/RescueFlowPaths';
import { rescueWallPaths } from '../../src/game/minigame/RescueWallPaths';
import { referenceSettings } from '../../src/game/settings';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';
import { replaySolution } from '../../tools/puzzles/replay';
import proofs from '../../tools/puzzles/solutions.json';

const colors = 26, vips = 21;
const solution = (id: number) => proofs.find(proof => proof.id === id)!.solution;
const wait = (puzzle: RescuePuzzle, seconds: number, dt = 1 / 60) => {
  for (let i = 0; i < Math.round(seconds / dt); i++) puzzle.update(dt);
};
function turn(puzzle: RescuePuzzle, wheel: number, direction: number, dt = 1 / 60) {
  const target = puzzle.wheels[wheel].angle + direction * Math.PI / 2;
  assert.ok(puzzle.beginDrag(wheel));
  for (let i = 0; i < 400 && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-8; i++) {
    const rest = target - puzzle.wheels[wheel].angle;
    puzzle.drag(Math.sign(rest) * Math.min(2 * dt, Math.abs(rest)) * puzzle.crank.gearRatio, dt); puzzle.update(dt);
  }
  puzzle.endDrag();
}
const amount = (value: BigNumber, expected: number) => assert.equal(value.compareTo(new BigNumber(String(expected))), 0, `${value.toSaveString()} is not ${expected}`);

test('all two-exit levels are full rescues at different frame rates, with every group at its own exit', () => {
  for (const id of rescueLayouts.filter(layout => layout.exits).map(layout => layout.id)) for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    assert.ok(replaySolution(rescueLayout(id), solution(id), dt, 2).passed, `${id} ${dt}`);
    const puzzle = new RescuePuzzle(rescueLayout(id));
    wait(puzzle, 2, dt);
    for (const [wheel, direction] of solution(id)) { if (puzzle.finished) break; turn(puzzle, wheel, direction, dt); wait(puzzle, 2, dt); }
    wait(puzzle, 3, dt);
    assert.equal(puzzle.rescued, puzzle.survivors.length);
    const own = puzzle.layout.exits![0];
    for (const person of puzzle.survivors) {
      const center = person.group === own.group ? own.center : puzzle.layout.exit;
      assert.ok(Math.hypot(person.x - center[0], person.z - center[1]) < puzzle.layout.safeRadius, `${id} ${person.group}`);
    }
  }
});

/** One door whose south mouth is the VIP exit, feeding the ordinary exit through its west mouth. */
function mixedDoor(first: 'survivor' | 'vip', counts: [number, number]): RescueLayout {
  const half = .9735458557716263, edge = 2.3026524850072128, second = first === 'vip' ? 'survivor' : 'vip';
  return { id: 1, bounds: [-11, -8, 5, 8], exit: [-7, 5.5], exits: [{ center: [0, 5.5], group: 'vip' }], safeRadius: 1.7, capacity: 4,
    walkSpeed: 3.6, rewardPerSurvivor: '1', vipReward: { most: '5', least: '2', step: '1', seconds: 15 },
    wheels: [
      { center: [0, 0], radius: 2.5, ports: [0, 2, 3], nextRoom: -1, outlets: [{ port: 2, room: -2 }, { port: 3, room: 0 }] },
      { center: [-7, 0], radius: 2.5, ports: [1, 2], nextRoom: -1, outlets: [{ port: 2, room: -1 }] }],
    rooms: [
      { kind: 'holding', floor: [[-7 + edge, -half, -edge, half]], wheel: 1, port: 1, spawn: [-3.5, 0], count: 0, columns: 2 },
      { kind: 'people', group: first, floor: [[-half, -7, half, -edge]], wheel: 0, port: 0, spawn: [0, -4], count: 0, columns: 2 }],
    wheelPassengers: [{ wheel: 0, pocket: 1, kind: 'people', group: first, count: counts[0] },
      { wheel: 0, pocket: 1, kind: 'people', group: second, count: counts[1] }],
  };
}

test('people sharing a compartment get off at their own exit and never block each other', () => {
  for (const first of ['survivor', 'vip'] as const) for (const counts of [[1, 1], [1, 3], [2, 2], [3, 1]] as [number, number][]) {
    const layout = mixedDoor(first, counts), puzzle = new RescuePuzzle(layout);
    // Compartments hold four people: give the second group the seats the first one left.
    puzzle.survivors.slice(counts[0]).forEach((person, i) => {
      person.slot = counts[0] + i; person.radial = 2.5 * (person.slot < 2 ? .46 : .74); person.across = (person.slot % 2 ? 1 : -1) * .28;
    });
    const count = (group: string, state: string) => puzzle.survivors.filter(person => person.group === group && person.state === state).length;
    const [vipCount, others] = first === 'vip' ? counts : [counts[1], counts[0]], label = `${first} ${counts}`;
    turn(puzzle, 0, 1); wait(puzzle, 4);
    assert.equal(count('vip', 'rescued'), vipCount, label);
    assert.equal(count('survivor', 'rescued'), 0, label);
    assert.ok(puzzle.survivors.every(person => person.group === 'vip' || person.area === 'wheel' && person.wheel === 0), 'others stay aboard');
    turn(puzzle, 0, 1); wait(puzzle, 3); turn(puzzle, 1, 1); wait(puzzle, 4);
    assert.equal(count('survivor', 'rescued'), others, label);
    assert.ok(puzzle.finished);
  }
});

test('the red-hat reward starts one second into an untouched attempt or at the first touch, then drops by steps to its floor at any frame rate', () => {
  const { seconds } = rescueLayout(vips).vipReward!;
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    const puzzle = new RescuePuzzle(rescueLayout(vips)), reward = puzzle.vipReward!;
    wait(puzzle, rescueTimerDelay, dt);
    amount(reward.amount, 5); assert.equal(reward.fill, 1);
    const touched = new RescuePuzzle(rescueLayout(vips));
    touched.beginDrag(3); wait(touched, .5, dt);
    assert.ok(Math.abs(touched.vipReward!.age - .5) <= dt * 1.5);
    const seen: string[] = [reward.amount.toIntegerString()];
    let last = 0;
    for (let i = 0; i < 6 * seconds / dt; i++) {
      puzzle.update(dt);
      const now = reward.amount.toIntegerString();
      if (now === seen.at(-1)) continue;
      seen.push(now);
      assert.ok(Math.abs(reward.age - (seen.length - 1) * seconds) <= dt * 1.5);
      last = reward.age;
    }
    assert.deepEqual(seen, ['5', '4', '3', '2', '1', '0']);
    assert.ok(last <= 5 * seconds + dt * 1.5);
    assert.equal(reward.fill, 0);
  }
});

test('saving the red hats sooner pays more for the same full rescue', () => {
  const play = (moves: readonly (readonly number[])[]) => {
    const puzzle = new RescuePuzzle(rescueLayout(vips));
    for (const [wheel, direction] of moves) { if (puzzle.finished) break; turn(puzzle, wheel, direction); wait(puzzle, 2.5); }
    wait(puzzle, 4);
    assert.equal(puzzle.rescued, 12); assert.equal(puzzle.lost, 0);
    return puzzle.reward;
  };
  // Red hats first takes three more turns than the shortest order, which saves them last.
  const early = play(solution(vips));
  const late = play([[0, -1], [2, -1], [1, 1], [3, 1], [0, 1], [0, 1], [3, 1], [0, -1], [0, -1], [1, 1]]);
  assert.equal(early.compareTo(rescueMaximumReward(rescueLayout(vips))), 0);
  assert.ok(late.compareTo(early) < 0);
  assert.ok(late.compareTo(rescueMinimumReward(rescueLayout(vips))) >= 0);
  amount(rescueMaximumReward(rescueLayout(vips)), 28); amount(rescueMinimumReward(rescueLayout(vips)), 8);
  for (const layout of rescueLayouts) if (!layout.vipReward)
    assert.equal(rescueMaximumReward(layout).compareTo(rescueMinimumReward(layout)), 0);
});

test('every VIP level can pay its full reward, and its red hats can leave before the others', () => {
  const levels = rescueLayouts.filter(layout => layout.vipReward);
  assert.deepEqual(levels.map(layout => layout.id), [21, 22, 23, 24, 25]);
  for (const layout of levels) {
    const puzzle = new RescuePuzzle(layout);
    let others = -1;
    wait(puzzle, rescueTimerDelay);
    for (const [wheel, direction] of solution(layout.id)) {
      if (puzzle.finished) break;
      turn(puzzle, wheel, direction); wait(puzzle, 1.5);
      if (others < 0 && puzzle.survivors.every(person => person.group !== 'vip' || person.state === 'rescued'))
        others = puzzle.survivors.filter(person => person.state !== 'rescued').length;
    }
    wait(puzzle, 3);
    assert.equal(puzzle.rescued, puzzle.survivors.length);
    assert.ok(others > 0, `Puzzle ${layout.id}`);
    assert.equal(puzzle.reward.compareTo(rescueMaximumReward(layout)), 0, `Puzzle ${layout.id} ${puzzle.reward.toIntegerString()}`);
  }
});

test('reserved routes are marked for their group, and both exits have open walls', () => {
  for (const id of [colors, vips]) {
    const layout = rescueLayout(id), { group } = layout.exits![0], paths = rescueFlowPaths(layout);
    assert.equal(paths.find(path => path.room === -2)!.group, group);
    assert.equal(paths.find(path => path.room === -1)!.group, undefined);
    assert.equal(rescueWallPaths(layout, referenceSettings).filter(path => !path.closed).length >= 2, true);
  }
});

test('level 26 mixes its two colors in shared doors, then gives each its own path and exit', () => {
  const puzzle = new RescuePuzzle(rescueLayout(colors)), doors = new Map([['survivor', new Set<number>()], ['purple', new Set<number>()]]);
  const note = () => { for (const person of puzzle.survivors) if (person.area === 'wheel') doors.get(person.group)!.add(person.wheel); };
  wait(puzzle, 1); note();
  const turned = new Set<number>();
  for (const [wheel, direction] of solution(colors)) { turned.add(wheel); turn(puzzle, wheel, direction); for (let i = 0; i < 20; i++) { wait(puzzle, .1); note(); } }
  assert.equal(puzzle.rescued, 16);
  assert.equal(turned.size, puzzle.wheels.length, 'every door is used');
  const plain = doors.get('survivor')!, purple = doors.get('purple')!;
  assert.equal([...plain].filter(door => purple.has(door)).length, 3);
  assert.ok([...plain].filter(door => !purple.has(door)).length >= 2);
  assert.ok([...purple].filter(door => !plain.has(door)).length >= 2);
});

test('levels 27 to 30 mix two colors, need every door, and only 29 and 30 have timed walls', () => {
  for (const id of [27, 28, 29, 30]) {
    const layout = rescueLayout(id), puzzle = new RescuePuzzle(layout);
    assert.deepEqual(layout.exits!.map(exit => exit.group), ['purple']);
    assert.equal(puzzle.survivors.filter(person => person.group === 'purple').length, 8);
    assert.equal(puzzle.survivors.filter(person => person.group === 'survivor').length, 8);
    assert.deepEqual(puzzle.woodenDoors.map(door => door.seconds), id < 29 ? [] : id === 29 ? [7, 7] : [10, 10]);
    assert.equal(new Set(solution(id).map(([wheel]) => wheel)).size, layout.wheels.length, `Puzzle ${id}`);
    for (const settle of [1, 2]) assert.ok(replaySolution(layout, solution(id), 1 / 60, settle).passed, `${id} ${settle}`);
    if (id >= 29) assert.ok(replaySolution(layout, solution(id), 1 / 60, 12).lost > 0, 'dawdling lets the zombies in');
  }
});

test('levels 27 to 30 punish a wrong door at most steps of the solution', () => {
  for (const id of [27, 28, 29, 30]) {
    const layout = rescueLayout(id), moves = solution(id);
    let risky = 0;
    moves.forEach(([wheel, direction], step) => {
      const wrong = layout.wheels.flatMap((_, other) => [-1, 1].map(turn => [other, turn]))
        .filter(([other, turn]) => other !== wheel || turn !== direction);
      if (wrong.some(move => replaySolution(layout, [...moves.slice(0, step), move], 1 / 30, 1.6).lost > 0)) risky++;
    });
    assert.ok(risky >= moves.length * .7, `Puzzle ${id}: ${risky} of ${moves.length}`);
  }
});

test('malformed groups, exits and rewards are rejected', () => {
  const broken = (change: (layout: any) => void) => {
    const layout = structuredClone(rescueLayout(vips)) as any;
    change(layout);
    assert.throws(() => validateRescueLayout(layout), /Invalid rescue|Invalid revolving|Unconnected/);
  };
  broken(d => { delete d.vipReward; });
  broken(d => { d.vipReward.seconds = 0; });
  broken(d => { d.vipReward.step = '0'; });
  broken(d => { d.vipReward.least = '9'; });
  broken(d => { d.exits[0].group = 'teal'; });
  broken(d => { d.exits[0].group = 'survivor'; });
  broken(d => { d.exits.push({ center: [9, 9], group: 'purple' }); });
  broken(d => { delete d.exits; });
  broken(d => { d.rooms.find((room: any) => room.kind === 'zombies').group = 'vip'; });
  broken(d => { d.rooms.find((room: any) => room.kind === 'people' && !room.group).group = 'teal'; });
});

test('saves keep the rescued count apart from timed gems', () => {
  const values = new Map<string, string>();
  const storage = { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); }, clear: () => values.clear() } as Storage;
  let save = new RescueSave(storage);
  for (const layout of rescueLayouts) if (layout.id < vips) save.settle(layout.id, rescueMaximumReward(layout), true);
  const before = save.gems.toNativeInt();
  assert.throws(() => save.settle(vips, new BigNumber('20'), false), /Invalid Rescue result/);
  save.settle(vips, new BigNumber('20'), false, 4);
  assert.equal(save.bestRescued(vips), 4, 'four early red hats are worth twenty gems, not twenty people');
  assert.equal(save.settle(vips, new BigNumber('8'), false, 8), false);
  assert.equal(save.bestRescued(vips), 8, 'more people for fewer gems still counts');
  assert.throws(() => save.settle(vips, new BigNumber('7'), true, 12), /Invalid Rescue result/);
  assert.equal(save.settle(vips, new BigNumber('20'), true, 12), false);
  save = new RescueSave(storage);
  assert.equal(save.status(vips), 'completed'); assert.equal(save.bestRescued(vips), 12);
  assert.equal(save.settle(vips, new BigNumber('28'), true, 12), true);
  assert.equal(save.gems.toNativeInt(), before + 28, 'a faster replay pays only the improvement');
  const raw = JSON.parse(values.get(RESCUE_SAVE_KEY)!);
  delete raw.data.puzzles[vips].rescued;
  values.set(RESCUE_SAVE_KEY, JSON.stringify(raw));
  assert.throws(() => new RescueSave(storage), /Invalid saved Rescue progress/);
});

test('levels 1 to 20 use no colored groups, extra exits or timed rewards', () => {
  for (const layout of rescueLayouts) if (layout.id <= 20) {
    assert.equal(layout.exits, undefined); assert.equal(layout.vipReward, undefined);
    assert.ok([...layout.rooms, ...layout.wheelPassengers ?? []].every(item => !item.group), `Puzzle ${layout.id}`);
  }
});

test('results saved before the VIP levels moved keep their rescues', () => {
  const load = (last: object, id = 14) => {
    const values = new Map<string, string>();
    const storage = { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null,
      getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); }, clear: () => values.clear() } as Storage;
    const save = new RescueSave(storage);
    for (const layout of rescueLayouts) if (layout.id < id) save.settle(layout.id, rescueMaximumReward(layout), true);
    const raw = JSON.parse(values.get(RESCUE_SAVE_KEY)!);
    raw.data.puzzles[id] = last;
    values.set(RESCUE_SAVE_KEY, JSON.stringify(raw));
    return new RescueSave(storage);
  };
  let save = load({ best: '2.8e1', completed: true, rescued: 12 });
  assert.equal(save.status(14), 'completed'); assert.equal(save.bestRescued(14), 12); assert.equal(save.status(15), 'available');
  save = load({ best: '2.8e1', completed: true, rescued: 12 }, 17);
  assert.equal(save.status(17), 'completed'); assert.equal(save.bestRescued(17), 12); assert.equal(save.status(18), 'available');
  save = load({ best: '2e1', completed: false, rescued: 4 });
  assert.equal(save.status(14), 'available'); assert.equal(save.bestRescued(14), 4);
  // The two-color level was briefly level 21, which is now a VIP level.
  save = load({ best: '1.2e1', completed: true }, 21);
  assert.equal(save.status(21), 'completed'); assert.equal(save.bestRescued(21), 12); assert.equal(save.status(22), 'available');
  save = load({ best: '5e0', completed: false }, 21);
  assert.equal(save.status(21), 'available'); assert.equal(save.bestRescued(21), 5);
  // Level 26 grew from twelve people to sixteen.
  save = load({ best: '1.2e1', completed: true }, colors);
  assert.equal(save.status(colors), 'completed'); assert.equal(save.bestRescued(colors), 16);
  save = load({ best: '8e0', completed: false }, colors);
  assert.equal(save.status(colors), 'available'); assert.equal(save.bestRescued(colors), 8);
  assert.throws(() => load({ best: '1.3e1', completed: true }, colors), /Invalid saved Rescue progress/);
  assert.throws(() => load({ best: '2e1', completed: false, rescued: 99 }), /Invalid saved Rescue progress/);
  assert.throws(() => load({ best: '2e1', completed: false }), /Invalid saved Rescue progress/);
});

test('level 25 adds the only wooden door among the VIP levels, and waiting for it costs people', () => {
  const doors = rescueLayouts.filter(layout => layout.vipReward && layout.rooms.some(room => room.woodenDoor));
  assert.deepEqual(doors.map(layout => layout.id), [25]);
  const moves = solution(25), play = (order: readonly (readonly number[])[]) => {
    const puzzle = new RescuePuzzle(rescueLayout(25));
    for (const [wheel, direction] of order) { if (puzzle.finished || puzzle.lost) break; turn(puzzle, wheel, direction); wait(puzzle, 1.5); }
    wait(puzzle, 3);
    return puzzle;
  };
  assert.equal(play(moves).rescued, 16);
  // The first turn takes the threatened people away from the planks; without it zombies reach them.
  assert.equal(moves[0][0], 4);
  assert.ok(play(moves.slice(1)).lost > 0);
});
