import { PuzzleModel } from './model';
import { randomSource, type PuzzleMove, type PuzzleTopology } from './topology';

export interface PuzzleProof {
  solution: PuzzleMove[];
  explored: number;
  rejectedMoves: number;
  testedMoves: number;
  rolloutWins: number;
  rollouts: number;
  score: number;
}

/** BFS gives a shortest full-rescue witness in the discrete model. Repeated complete states are pruned. */
export function solveTopology(topology: PuzzleTopology, maxStates = 35000, maxMoves = 32): PuzzleProof | undefined {
  const model = new PuzzleModel(topology), start = model.initial();
  if (!start) return;
  const states = [start], parents = [-1], moves: PuzzleMove[] = [[-1, 0]], depths = [0];
  const seen = new Set([model.key(start)]);
  let rejectedMoves = 0, testedMoves = 0;
  for (let cursor = 0; cursor < states.length && states.length < maxStates; cursor++) {
    if (model.won(states[cursor])) {
      const solution: PuzzleMove[] = [];
      for (let at = cursor; parents[at] !== -1; at = parents[at]) solution.push(moves[at]);
      solution.reverse();
      if (!solution.length) return;
      return { solution, explored: states.length, rejectedMoves, testedMoves, rolloutWins: 0, rollouts: 0, score: 0 };
    }
    if (depths[cursor] >= maxMoves) continue;
    for (let wheel = 0; wheel < topology.nodes.length; wheel++) for (const direction of [-1, 1]) {
      const move: PuzzleMove = [wheel, direction];
      testedMoves++;
      const next = model.move(states[cursor], move);
      if (!next) { rejectedMoves++; continue; }
      const key = model.key(next);
      if (seen.has(key)) continue;
      seen.add(key); states.push(next); parents.push(cursor); moves.push(move); depths.push(depths[cursor] + 1);
    }
  }
}

/** A reproducible estimate, not a claim about all infinite move sequences or human skill. */
export function scoreDifficulty(topology: PuzzleTopology, proof: PuzzleProof) {
  const model = new PuzzleModel(topology), random = randomSource(topology.seed ^ 0x452821e6);
  const trials = 256, budget = Math.min(40, proof.solution.length + 8);
  let wins = 0;
  for (let trial = 0; trial < trials; trial++) {
    let state: Uint8Array = model.initial()!;
    const visited = new Set([model.key(state)]);
    for (let turn = 0; turn < budget; turn++) {
      const choices: (Uint8Array | undefined)[] = [];
      for (let wheel = 0; wheel < topology.nodes.length; wheel++) for (const direction of [-1, 1]) {
        const next = model.move(state, [wheel, direction]);
        if (!next || !visited.has(model.key(next))) choices.push(next);
      }
      if (!choices.length) break;
      const next = choices[Math.floor(random() * choices.length)];
      if (!next) break;
      state = next; visited.add(model.key(state));
      if (model.won(state)) { wins++; break; }
    }
  }
  proof.rollouts = trials; proof.rolloutWins = wins;
  proof.score = Math.round((proof.solution.length + Math.log2(proof.explored + 1) * 1.5
    + 4 * proof.rejectedMoves / Math.max(1, proof.testedMoves) + 6 * (1 - wins / trials)) * 100) / 100;
  return proof;
}
