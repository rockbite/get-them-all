import type { PuzzleMove, PuzzleTopology } from './topology';

/** Counts only: four world-facing pockets per door, then north/left/right queues, then the exit. */
export class PuzzleModel {
  readonly stride = 14;
  readonly people = 12;
  private readonly source: boolean[];
  readonly exit: number;
  constructor(readonly topology: PuzzleTopology) {
    this.exit = topology.nodes.length * this.stride;
    this.source = topology.nodes.map((_, i) => !topology.nodes.some(node => node.parent === i));
  }
  initial() {
    const state = new Uint8Array(this.exit + 2);
    this.topology.nodes.forEach((node, i) => {
      const at = i * this.stride;
      state[at + 8] = node.people;
      state[at + 11] = node.left;
      state[at + 13] = node.right;
    });
    return this.settle(state) ? state : undefined;
  }
  key(state: Uint8Array) { return String.fromCharCode(...state); }
  won(state: Uint8Array) { return state[this.exit] === this.people; }
  move(state: Uint8Array, [wheel, direction]: PuzzleMove) {
    const next = state.slice(), at = wheel * this.stride;
    for (let port = 0; port < 4; port++) {
      const target = (port + direction + 4) % 4;
      next[at + target * 2] = state[at + port * 2];
      next[at + target * 2 + 1] = state[at + port * 2 + 1];
    }
    return this.settle(next) ? next : undefined;
  }
  private settle(state: Uint8Array) {
    for (let pass = 0; pass < 32; pass++) {
      let changed = false;
      for (let i = 0; i < this.topology.nodes.length; i++) {
        const at = i * this.stride, node = this.topology.nodes[i];
        for (let slot = 0; slot < 7; slot++) if (state[at + slot * 2] && state[at + slot * 2 + 1]) return false;
        // Everyone leaves the south mouth. Zombies in the safe-area corridor endanger later arrivals.
        const target = node.parent === -1 ? this.exit : node.parent * this.stride + 8;
        if (state[at + 4] || state[at + 5]) {
          if (target === this.exit && state[at + 4] && state[target + 1]) return false;
          state[target] += state[at + 4]; state[target + 1] += state[at + 5];
          state[at + 4] = state[at + 5] = 0; changed = true;
        }
        // A zombie can return to a leaf's human room; it stays there after the room empties.
        if (this.source[i] && state[at + 1]) {
          if (state[at + 8] || state[at]) return false;
          state[at + 9] += state[at + 1]; state[at + 1] = 0; changed = true;
        }
        for (const [port, queue] of [[0, 8], [3, 10], [1, 12]]) {
          if (port === 3 && !node.left || port === 1 && !node.right) continue;
          const pocket = at + port * 2;
          for (let kind = 0; kind < 2; kind++) {
            if (port === 0 && kind === 1 && this.source[i]) continue;
            const count = Math.min(state[at + queue + kind], 4 - state[pocket + kind]);
            if (!count) continue;
            if (state[pocket + 1 - kind] || state[at + queue + 1 - kind]) return false;
            state[at + queue + kind] -= count; state[pocket + kind] += count; changed = true;
          }
        }
      }
      if (!changed) return true;
    }
    throw Error('Puzzle flow did not settle');
  }
}
