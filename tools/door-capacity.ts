/**
 * Measures how many walkers per second the real revolving door admits, for every blade and
 * sampled door radius across the speeds that door can turn at, and writes
 * src/game/data/door-capacity.json for src/game/economy/DoorCapacity.ts.
 * Run `npm run door:measure` after any change to the door or the crowd around it.
 *
 * Method
 * - The game's Gate and DoorTraffic run headless at the game's tick, with walkMultiplier 1 and
 *   no vehicle terminal.
 * - Speed. The motor stays at level 0. Each tick the door is cranked through Gate.crank, at the
 *   top gear and with no flywheel, by the angle the wanted speed covers in one tick. Gate then
 *   turns at exactly that speed, and a run throws if it did not. The door's speed decides what
 *   it passes, whichever of motor and hand supplies it, and crowd load does not slow it.
 * - Speeds per cell: at rest, the tip-speed steps up to the blade rating, and the normal crank rating at the top gear.
 * - Crowd. Before every tick the crowd is refilled to the game's own budget, doorCrowd(radius)
 *   in Crowd.ts, which counts walkers outside and inside the drum. A run throws if the crowd
 *   fell short of it. Newcomers appear 4 m in front of the ring, about where the nearest
 *   station stands, and each figure is one walker. What the door passes rises with the crowd
 *   pressing on it, so the table holds for this budget and no other.
 * - Window. The warm-up is the longer of 8 s times radius over base radius, because a bigger
 *   door takes longer to fill, and three quarters of a turn. Admissions are then counted over
 *   whole turns covering at least 30 s, so each compartment passes the exit equally often.
 * - At rest the flow depends on where the blades stopped. The rest value is the mean over three
 *   rest angles evenly spaced across one compartment. A resting door silts up slowly, so each angle warms
 *   up twice as long as a turning door and is counted for one normal fill window.
 * - DoorTraffic's seeded generator is the only randomness, so a rerun gives the same table.
 * - Measure radius anchors spanning the playable tiers. Rules interpolate between their measured
 *   rates for the same drive settings. Budget workers so the live game can keep running.
 */
import { fork } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { doorCrowd } from '../src/game/Crowd';
import { doorHardCaps } from '../src/game/economy/types';
import { radiusAt } from '../src/game/UpgradeCatalog';
import { measure, restAngles, restWarmFactor, sampleSpeeds, tick, warmSeconds, windowSeconds } from '../src/game/crowd/SparseWheelProbe';
import settings from '../src/game/preferred.json';

export { measure };

function measureCell(blade: number, size: number) {
  const speeds = sampleSpeeds(blade, size);
  const samples = speeds.map(speed => measure(blade, size, speed));
  return {
    speeds,
    perSecond: samples.map(sample => Math.round(sample.perSecond * 1000) / 1000),
    waiting: samples.map(sample => Math.round(sample.waiting)),
  };
}
type Cell = ReturnType<typeof measureCell>;

async function writeTable() {
  const started = performance.now();
  const blades = Array.from({ length: doorHardCaps.blade + 1 }, (_, blade) => blade);
  // Sample every third size and both retail endgame sizes. Between them the
  // runtime interpolates the two measured rates by physical drum radius.
  const sizes = [0, 3, 6, 9, 11, 12];
  const cells: Record<number, Cell>[] = blades.map(() => ({}));
  // Taken from the end, so the largest doors, which take longest, start first.
  const queue = sizes.flatMap(size => blades.map(blade => ({ blade, size })));
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, availableParallelism() - 2)) }, async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const { blade, size } = next;
      const cell = cells[blade][size] = await new Promise<Cell>((resolve, reject) => {
        const child = fork(file, [String(blade), String(size)]);
        child.once('message', measured => resolve(measured as Cell));
        child.once('exit', code => { if (code) reject(new Error(`blade ${blade}, size ${size} stopped with exit code ${code}`)); });
      });
      console.log(`blade ${blade} size ${size}: ${cell.perSecond.join(' ')}`);
    }
  }));
  const lines = (record: object, indent: string) => Object.entries(record).map(([key, value]) =>
    `${indent}"${key}": ${Array.isArray(value) ? `[${value.join(', ')}]` : JSON.stringify(value)}`).join(',\n');
  const head = lines({
    about: 'Walkers per second the real door admits. Written by `npm run door:measure` (tools/door-capacity.ts, which '
      + 'describes the method). Do not edit: run the tool again after changing the door or the crowd around it.',
    fields: 'cells[blade][size]. speeds: door speed in rad/s, from rest through tip-speed samples to the top-gear normal crank rating. '
      + 'perSecond: walkers admitted per second at that speed. waiting: mean walkers still outside the ring; the rest of '
      + 'the crowd budget was inside the drum. crowd: the crowd budget for each size.',
    window: 'Warm-up: the longer of warmSeconds x radius / baseRadius and 0.75 turn. Then whole turns covering at least '
      + 'windowSeconds. At rest: the mean of restAngles rest angles, each warmed up for restWarmFactor x warmSeconds x '
      + 'radius / baseRadius and counted for warmSeconds x radius / baseRadius.',
    tick, warmSeconds, windowSeconds, restAngles, restWarmFactor,
    baseRadius: settings.radius,
    sizes,
    crowd: sizes.map(size => doorCrowd(radiusAt(size, settings.radius))),
  }, '  ');
  const body = blades.map(blade => `    "${blade}": {\n${sizes.map(size =>
    `      "${size}": {\n${lines(cells[blade][size], '        ')}\n      }`).join(',\n')}\n    }`).join(',\n');
  writeFileSync(new URL('../src/game/data/door-capacity.json', import.meta.url), `{\n${head},\n  "cells": {\n${body}\n  }\n}\n`);
  console.log(`Wrote door-capacity.json in ${Math.round((performance.now() - started) / 1000)} s.`);
}

const file = fileURLToPath(import.meta.url);
if (process.argv[1] === file) {
  if (process.send) process.send(measureCell(Number(process.argv[2]), Number(process.argv[3])));
  else writeTable();
}
