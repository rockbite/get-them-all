import { exitFadeLength, exitFadeStart } from '../../game/crowd/exitFade';
import { EXIT_ANGLE } from '../../game/gate/GateContact';

// Fill the center, then the corners and edges. A full clearing gains the unused
// midpoints of a finer grid, so old deliveries keep their ground positions.
const first = [[0, 0], [1, -1], [-1, 1], [1, 1], [-1, -1], [0, 1], [1, 0], [0, -1], [-1, 0]];
const clearingAngle = EXIT_ANGLE - 0.55;
const clearingDistance = exitFadeStart + exitFadeLength * 0.58;
const exitX = Math.cos(EXIT_ANGLE), exitZ = Math.sin(EXIT_ANGLE);

export function poopLanding(slot: number, seed: number) {
  let across: number, forward: number, step = 1;
  if (slot < first.length) {
    [across, forward] = first[slot];
  } else {
    let divisions = 4;
    while (slot >= (divisions + 1) ** 2) divisions *= 2;
    const oldWidth = divisions / 2 + 1;
    const index = slot - oldWidth ** 2;
    // Each pair of rows introduces half a row of edge midpoints and one full row.
    const pairWidth = divisions / 2 + divisions + 1;
    const rowPair = Math.floor(index / pairWidth), column = index % pairWidth;
    const oddRow = column >= divisions / 2;
    step = 2 / divisions;
    across = -1 + step * (oddRow ? column - divisions / 2 : 2 * column + 1);
    forward = -1 + step * (2 * rowPair + Number(oddRow));
  }
  // Small irregularities break up the grid without displacing its neighbors.
  // Shift the entire lattice smoothly so even later subdivisions stay distinct.
  const side = 2.35 * across + 0.43 * Math.sin(1.7 * forward + 0.6) + 0.24 * Math.cos(2.5 * across + 1.8 * forward);
  const depth = 2.7 * forward + 0.68 * Math.sin(1.85 * across + 1.2 * forward + 0.2);
  const jitter = ((seed % 251) / 250 - 0.5) * 0.12 * step;
  return {
    x: Math.cos(clearingAngle) * clearingDistance - exitZ * side + exitX * (depth + jitter),
    z: Math.sin(clearingAngle) * clearingDistance + exitX * side + exitZ * (depth + jitter),
  };
}
