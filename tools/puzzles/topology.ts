/** Seeded, directed chamber trees. Rendering and solving consume the same topology. */
export interface PuzzleNode { parent: number; people: number; left: number; right: number; }
export interface PuzzleTopology { seed: number; nodes: PuzzleNode[]; }
export type PuzzleMove = readonly [wheel: number, direction: number];

export function randomSource(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = Math.imul(state ^ state >>> 15, 1 | state);
    value ^= value + Math.imul(value ^ value >>> 7, 61 | value);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

const trees = [[-1], [1, -1], [1, 2, -1], [2, 2, -1], [1, 2, 3, -1],
  [2, 2, 3, -1], [1, 3, 3, -1], [2, 3, 4, 4, -1], [2, 2, 4, 4, -1], [1, 2, 4, 4, -1]];

export function buildTopology(seed: number): PuzzleTopology {
  const random = randomSource(seed), parents = trees[seed % trees.length];
  const nodes = parents.map(parent => ({ parent, people: 0, left: 0, right: 0 }));
  const leaves = nodes.map((_, i) => i).filter(i => !parents.includes(i));
  for (const leaf of leaves) nodes[leaf].people++;
  for (let i = leaves.length; i < 12; i++) {
    const eligible = nodes.map((_, i) => i).filter(i => leaves.includes(i) || nodes[i].people < 4);
    const index = random() < .75 ? leaves[Math.floor(random() * leaves.length)] : eligible[Math.floor(random() * eligible.length)];
    nodes[index].people++;
  }
  for (const node of nodes) {
    const side = Math.floor(random() * 4);
    if (side !== 0) node[side === 1 ? 'left' : 'right'] = 1 + Math.floor(random() * 4);
    if (side === 3 && random() < .35) node.left = 1 + Math.floor(random() * 3);
  }
  if (!nodes.some(node => node.left || node.right)) nodes[0].right = 1;
  return { seed, nodes };
}

/** Ignore node numbering and global mirror images; population changes remain meaningful. */
export function topologyKey(topology: PuzzleTopology) {
  const key = (index: number, mirror: boolean): string => {
    const node = topology.nodes[index];
    const children = topology.nodes.flatMap((child, i) => child.parent === index ? [key(i, mirror)] : []).sort();
    return `${node.people}:${mirror ? node.right : node.left}:${mirror ? node.left : node.right}[${children.join(',')}]`;
  };
  const root = topology.nodes.findIndex(node => node.parent === -1);
  return [key(root, false), key(root, true)].sort()[0];
}
