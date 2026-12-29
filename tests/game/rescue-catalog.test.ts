import assert from 'node:assert/strict';
import test from 'node:test';
import { rescueLayout, rescueLayouts, validateRescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { rescueFlowPaths } from '../../src/game/minigame/RescueFlowPaths';
import { RescuePuzzleFeedback } from '../../src/debug/RescuePuzzleFeedback';
import { registerRescueCheats } from '../../src/debug/RescueCheats';
import { CheatCommandRegistry } from '../../src/debug/CheatCommandRegistry';
import { playerSaveKey } from '../../src/storage/playerSaveScope';
import { buildTopology, topologyKey, type PuzzleTopology, type PuzzleMove } from '../../tools/puzzles/topology';
import { buildVisualLayout } from '../../tools/puzzles/layout';
import { PuzzleModel } from '../../tools/puzzles/model';
import { solveTopology, scoreDifficulty } from '../../tools/puzzles/solver';
import { replaySolution } from '../../tools/puzzles/replay';
import proofs from '../../tools/puzzles/solutions.json';

test('the original ten puzzles retain their renumbering, followed by the new mechanic boards', () => {
  assert.deepEqual(rescueLayouts.map(layout => layout.id), Array.from({ length: 19 }, (_, i) => i + 1));
  assert.deepEqual(proofs.slice(0, 9).map(proof => proof.previousId), [1, 4, 91, 101, 102, 103, 104, 105, 106]);
  for (const layout of rescueLayouts) validateRescueLayout(layout);
  for (const id of [0, 20, 91, 100, 101, 102, 103, 104, 105, 106, 1.5, NaN])
    assert.throws(() => rescueLayout(id), /Unknown rescue puzzle/);
});

test('puzzles 1–3 retain their selected layouts and rescue solutions, with four zombies in puzzle 1', () => {
  for (const proof of proofs.slice(0, 3)) {
    const topology = buildTopology(proof.seed!);
    assert.equal(topologyKey(topology), proof.key);
    const layout = rescueLayout(proof.id);
    const expected = buildVisualLayout(topology, proof.id);
    if (proof.id === 1) expected.rooms.find(room => room.kind === 'zombies')!.count = 4;
    assert.deepEqual(layout, expected);
    if (proof.id === 1) assert.equal(new RescuePuzzle(layout).zombies.length, 4);
    const model = new PuzzleModel(topology);
    let state = model.initial()!;
    for (const move of proof.solution) {
      const before = state.slice(), next = model.move(state, move as unknown as PuzzleMove);
      assert.deepEqual(state, before);
      assert.ok(next); state = next;
    }
    assert.ok(model.won(state));
    assert.ok(replaySolution(layout, proof.solution, 1 / 30, proof.settleSeconds).passed);
  }
});

test('all puzzles mark every source, connecting corridor and rescue exit with arrows', () => {
  for (const layout of rescueLayouts) {
    const paths = rescueFlowPaths(layout);
    assert.equal(paths.length, layout.rooms.length + (layout.roomThreats?.length ?? 0) + 1, `Puzzle ${layout.id}`);
    for (const path of paths) {
      if (path.fromWheel >= 0) {
        const wheel = layout.wheels[path.fromWheel];
        if (wheel.outlets) assert.ok(wheel.outlets.some(outlet => outlet.port === path.fromPort && outlet.room === path.room));
        else { assert.equal(path.fromPort, 2); assert.equal(path.room, wheel.nextRoom); }
      }
      if (path.room < 0) { assert.equal(path.toWheel, -1); continue; }
      const room = layout.rooms[path.room];
      assert.equal(path.toWheel, room.wheel); assert.equal(path.toPort, room.port);
      for (const point of path.points) assert.ok(room.floor.some(rect =>
        point[0] >= rect[0] && point[0] <= rect[2] && point[1] >= rect[1] && point[1] <= rect[3]));
    }
  }
});

test('puzzles 7 and 10 retain passengers inside closed door compartments without a corridor or arrow', () => {
  for (const id of [7, 10]) {
    const layout = rescueLayout(id), puzzle = new RescuePuzzle(layout);
    const groups = id === 7 ? [
      { wheel: 2, pocket: 3, kind: 'zombies', count: 4 },
      { wheel: 3, pocket: 1, kind: 'people', count: 4 },
    ] : [{ wheel: 3, pocket: 1, kind: 'people', count: 3 }];
    assert.deepEqual(layout.wheelPassengers, groups);
    assert.equal(puzzle.survivors.length, id === 7 ? 16 : 12);
    assert.equal(puzzle.zombies.length, id === 7 ? 16 : 12);
    const inside = puzzle.actors.filter(actor => actor.room === -1);
    assert.equal(inside.length, id === 7 ? 8 : 3);
    assert.ok(inside.every(actor => actor.area === 'wheel' && actor.motion === 'riding'));
    for (const group of groups) {
      assert.equal(layout.wheels[group.wheel].ports.includes(group.pocket), false);
      assert.ok(!rescueFlowPaths(layout).some(path => path.toWheel === group.wheel && path.toPort === group.pocket));
    }
    const invalid = structuredClone(layout);
    invalid.wheelPassengers![0].count = 5;
    assert.throws(() => validateRescueLayout(invalid), /Invalid revolving rescue layout/);
  }
});

test('puzzle 10 keeps all four survivor groups and every zombie group when reducing to twelve survivors', () => {
  const puzzle = new RescuePuzzle(rescueLayout(10));
  const groups = new Map<string, number>();
  for (const actor of puzzle.survivors) {
    assert.equal(actor.area, 'wheel');
    const key = `${actor.wheel}:${actor.pocket}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  assert.deepEqual([...groups].sort(), [['0:0', 3], ['0:3', 3], ['1:2', 3], ['3:1', 3]]);
  assert.equal(puzzle.zombies.length, 12);
  assert.equal(puzzle.layout.capacity, 4);
});

test('ratings cover the new catalog and remain atomic when saving fails', () => {
  const values = new Map<string, string>();
  let fail = false;
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) { if (fail) throw Error('quota'); values.set(key, value); },
  };
  const feedback = new RescuePuzzleFeedback(storage);
  feedback.set(1, 'easy'); feedback.set(10, 'hard'); feedback.set(11, 'right'); feedback.set(12, 'hard'); feedback.set(13, 'right');
  assert.ok(values.has(playerSaveKey('rescue-puzzle-feedback')));
  assert.deepEqual(new RescuePuzzleFeedback(storage).export(),
    [{ id: 1, rating: 'easy' }, { id: 10, rating: 'hard' }, { id: 11, rating: 'right' }, { id: 12, rating: 'hard' }, { id: 13, rating: 'right' }]);
  fail = true;
  assert.throws(() => feedback.set(1, 'right'), /quota/);
  assert.equal(feedback.get(1), 'easy');
  assert.throws(() => feedback.set(20, 'easy'), /Unknown rescue puzzle/);
  values.set(playerSaveKey('rescue-puzzle-feedback'), '{broken');
  assert.throws(() => new RescuePuzzleFeedback(storage));
});

test('Puzzle lab is the only puzzle shortcut, while commands expose every playable ID', () => {
  const registry = new CheatCommandRegistry(), opened: number[] = [], messages: string[] = [];
  let browsed = 0;
  const context = { print: (message: string) => messages.push(message), resetSave() {}, toggleFpsOverlay: () => false };
  registerRescueCheats(registry, id => opened.push(id), () => browsed++, () => [{ id: 4, rating: 'easy' }]);
  assert.deepEqual(registry.list().filter(command => command.button).map(command => command.name),
    ['puzzles']);
  for (const { id } of rescueLayouts) registry.execute(`mini${id}`, [], context);
  assert.deepEqual(opened, rescueLayouts.map(layout => layout.id));
  registry.execute('mini', ['10'], context); assert.equal(opened.at(-1), 10);
  registry.execute('mini', ['101'], context); assert.equal(opened.length, rescueLayouts.length + 1);
  registry.execute('puzzles', [], context); assert.equal(browsed, 1);
  registry.execute('puzzles', ['10'], context); assert.equal(browsed, 1);
  assert.equal(messages.length, 2);
  assert.ok(!registry.list().some(command => command.name === 'mini101'));
  registry.execute('puzzlefeedback', [], context);
  assert.deepEqual(JSON.parse(messages.at(-1)!), [{ id: 4, rating: 'easy' }]);
});
test('canonical topology removes numbering and global mirrors without erasing population differences', () => {
  const topology: PuzzleTopology = { seed: 1, nodes: [
    { parent: 2, people: 8, left: 2, right: 0 }, { parent: 2, people: 4, left: 0, right: 1 },
    { parent: -1, people: 0, left: 0, right: 0 },
  ] };
  const mirrored = { ...topology, nodes: topology.nodes.map(node => ({ ...node, left: node.right, right: node.left })) };
  assert.equal(topologyKey(topology), topologyKey(mirrored));
  assert.equal(topologyKey(topology), topologyKey({ ...topology, nodes: [topology.nodes[1], topology.nodes[0], topology.nodes[2]] }));
  mirrored.nodes[0].people--;
  assert.notEqual(topologyKey(topology), topologyKey(mirrored));
  assert.deepEqual(buildTopology(20261218), buildTopology(20261218));
});

test('search budgets reject incomplete candidates, and difficulty sampling is reproducible', () => {
  const topology = buildTopology(proofs[0].seed!);
  assert.equal(solveTopology(topology, 1), undefined);
  assert.equal(solveTopology(topology, 35000, 1), undefined);
  const proof = solveTopology(topology)!;
  assert.ok(proof);
  assert.deepEqual(proof.solution, proofs[0].solution);
  assert.deepEqual(scoreDifficulty(topology, { ...proof }), scoreDifficulty(topology, { ...proof }));
});
