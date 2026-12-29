import type { RescueLayout } from '../../../../src/game/minigame/RescueLayout';
export type Move = readonly [number, number];

/** Audit-only fully settled model. Human labels observe origin, never alter routing. */
export class GroupOrderModel {
  readonly groups;
  readonly stride: number;
  readonly roomCell: number;
  readonly exitCell: number;
  readonly zombie: number;

  constructor(readonly layout: RescueLayout, readonly order?: readonly number[]) {
    if (layout.rooms.some(room => room.count) || layout.wheels.some(wheel => wheel.initialAngle))
      throw Error('Group-order audit requires preloaded groups and zero initial angles');
    this.groups = layout.wheelPassengers!.filter(group => group.kind === 'people');
    this.stride = this.groups.length + 1;
    this.zombie = this.groups.length;
    this.roomCell = layout.wheels.length * 4;
    this.exitCell = this.roomCell + layout.rooms.length;
  }

  initial() {
    const state = new Uint8Array((this.exitCell + 1) * this.stride);
    let groupIndex = 0;
    for (const group of this.layout.wheelPassengers!) {
      const kind = group.kind === 'people' ? groupIndex++ : this.zombie;
      state[(group.wheel * 4 + group.pocket) * this.stride + kind] += group.count;
    }
    return this.settle(state) ? state : undefined;
  }

  key(state: Uint8Array) { return String.fromCharCode(...state); }
  won(state: Uint8Array) {
    return this.groups.every((group, index) => state[this.exitCell * this.stride + index] === group.count);
  }

  move(state: Uint8Array, [wheel, direction]: Move) {
    const next = state.slice();
    for (let port = 0; port < 4; port++) for (let kind = 0; kind < this.stride; kind++)
      next[(wheel * 4 + (port + direction + 4) % 4) * this.stride + kind] = state[(wheel * 4 + port) * this.stride + kind];
    return this.settle(next) ? next : undefined;
  }

  private humans(state: Uint8Array, cell: number) {
    let count = 0;
    for (let group = 0; group < this.zombie; group++) count += state[cell * this.stride + group];
    return count;
  }

  private settle(state: Uint8Array) {
    for (let pass = 0; pass < 50; pass++) {
      let changed = false;
      for (let cell = 0; cell <= this.exitCell; cell++)
        if (this.humans(state, cell) && state[cell * this.stride + this.zombie]) return false;
      for (let wheel = 0; wheel < this.layout.wheels.length; wheel++) {
        for (const outlet of this.layout.wheels[wheel].outlets!) {
          const source = (wheel * 4 + outlet.port) * this.stride;
          const target = (outlet.room === -1 ? this.exitCell : this.roomCell + outlet.room) * this.stride;
          const active = this.order?.find(group => state[this.exitCell * this.stride + group] < this.groups[group].count);
          for (let kind = 0; kind < this.stride; kind++) {
            if (!state[source + kind]) continue;
            // Inactive humans may rotate within their source wheel but cannot be handed off.
            if (this.order && kind !== this.zombie && kind !== active) return false;
            state[target + kind] += state[source + kind];
            state[source + kind] = 0;
            changed = true;
          }
        }
      }
      for (let room = 0; room < this.layout.rooms.length; room++) {
        const source = (this.roomCell + room) * this.stride;
        const authored = this.layout.rooms[room];
        const targetCell = authored.wheel * 4 + authored.port;
        const target = targetCell * this.stride;
        if (this.humans(state, this.roomCell + room) && state[source + this.zombie]) return false;
        for (let kind = 0; kind < this.stride; kind++) {
          const occupancy = kind === this.zombie ? state[target + this.zombie] : this.humans(state, targetCell);
          const count = Math.min(state[source + kind], this.layout.capacity - occupancy);
          if (!count) continue;
          if (kind === this.zombie ? this.humans(state, targetCell) : state[target + this.zombie]) return false;
          state[source + kind] -= count;
          state[target + kind] += count;
          changed = true;
        }
      }
      if (!changed) return true;
    }
    throw Error('Group-order flow did not settle');
  }
}

export function solveGroupOrder(layout: RescueLayout, order?: readonly number[], maxStates = 100000, maxDepth = 36) {
  const model = new GroupOrderModel(layout, order), initial = model.initial();
  if (!initial) return { status: 'invalid-initial', explored: 0 };
  const states = [initial], parents = [-1], moves: Move[] = [[-1, 0]], depths = [0];
  const seen = new Set([model.key(initial)]);
  let depthLimited = false;
  for (let cursor = 0; cursor < states.length && states.length < maxStates; cursor++) {
    if (model.won(states[cursor])) {
      const solution: Move[] = [];
      for (let at = cursor; parents[at] !== -1; at = parents[at]) solution.push(moves[at]);
      return { status: 'solved', explored: states.length, solution: solution.reverse() };
    }
    if (depths[cursor] >= maxDepth) { depthLimited = true; continue; }
    for (let wheel = 0; wheel < layout.wheels.length; wheel++) for (const direction of [-1, 1]) {
      const move: Move = [wheel, direction], next = model.move(states[cursor], move);
      if (!next) continue;
      const key = model.key(next);
      if (seen.has(key)) continue;
      seen.add(key); states.push(next); parents.push(cursor); moves.push(move); depths.push(depths[cursor] + 1);
    }
  }
  return { status: states.length >= maxStates ? 'state-limit' : depthLimited ? 'depth-limit' : 'exhausted', explored: states.length };
}
