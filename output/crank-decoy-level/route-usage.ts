import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { playTimedRescueSolution } from '../../src/debug/RescueTimedPlayback';
import { timed, type Move } from './replay';

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const layout = read('./candidate.json'), solution = read('./first-proof.json').solution as Move[];
const puzzle = new RescuePuzzle(layout), update = puzzle.update.bind(puzzle);
const rooms = layout.rooms.map((_: unknown, room: number) => ({ room, people: new Set<number>(), zombies: new Set<number>() }));
puzzle.update = dt => {
  update(dt);
  puzzle.actors.forEach((actor, index) => {
    if (actor.area === 'wheel' || actor.area === 'exit' || actor.room < 0) return;
    rooms[actor.room][actor.zombie ? 'zombies' : 'people'].add(index);
  });
};
const snapshots: unknown[] = [];
playTimedRescueSolution(puzzle, [{ wait: 120 }], 1 / 60, 1.2);
for (const [at, [wheel, direction]] of solution.entries()) {
  playTimedRescueSolution(puzzle, timed([[wheel, direction]], 120, 0), 1 / 60, 1.2);
  snapshots.push({ turn: at + 1, wheel, direction, rescued: puzzle.rescued, lost: puzzle.lost,
    decoys: puzzle.zombies.slice(-2).map(actor => ({ area: actor.area, motion: actor.motion, room: actor.room,
      wheel: actor.wheel, physicalPocket: actor.wheel < 0 ? -1 :
        ((actor.pocket + Math.round(puzzle.wheels[actor.wheel].angle / (Math.PI / 2))) % 4 + 4) % 4 })) });
}
assert.equal(puzzle.rescued, 12);
assert.equal(puzzle.lost, 0);
assert.ok(rooms.every((room: { people: Set<number>; zombies: Set<number> }) => room.people.size + room.zombies.size > 0));
const result = { rescued: puzzle.rescued, lost: puzzle.lost, initialIdle: 120, everyMoveWait: 120,
  rooms: rooms.map((room: { room: number; people: Set<number>; zombies: Set<number> }) => ({ room: room.room,
    people: [...room.people], zombies: [...room.zombies] })), snapshots };
writeFileSync(new URL('./route-usage.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log({ rescued: puzzle.rescued, lost: puzzle.lost, initialIdle: 120, everyMoveWait: 120,
  rooms: result.rooms.map((room: { room: number; people: number[]; zombies: number[] }) => ({ room: room.room,
    people: room.people.length, zombies: room.zombies.length })) });
