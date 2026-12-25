// Builds the Rockbite model for the side-by-side logo intro: node tools/build-side-by-side-logo.mjs
//
// The lab sculpt has "ROCKBITE" fused to the underside of the head, which suits the stacked logo.
// Side by side, the two stand apart, so each needs an edge of its own where they were joined.
// This takes the sculpt's head and lettering as they are up to the join, and finishes each one:
// every letter gets a rounded top at the lettering's height, and the head gets a rounded, closed
// base that carries on its own curve. Nothing else of the sculpt is changed, and the sculpt file
// is not written to.
import { readFileSync, writeFileSync } from 'node:fs';

const SOURCE = 'src/lab/logo/rockbite.glb';
const OUTPUT = 'src/lab/logo-intro/rockbite-side-by-side.glb';
// Heights in the sculpt. Below ROW_CUT the letters are still themselves; above HEAD_CUT the head
// is. Between the two the sculpt blends one into the other, and that part is rebuilt.
const ROW_CUT = 1.2, ROW_TOP = 1.267;
const HEAD_CUT = 1.34, HEAD_BOTTOM = 1.285;
// Rounding: how far a letter's top edge draws in, how far the head's base draws in beyond its
// own slope, and how many rings of triangles each rounding gets.
const ROW_ROUND = .045, HEAD_ROUND = .05, RINGS = 3;

function readSculpt() {
  const file = readFileSync(SOURCE);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString());
  const binary = file.subarray(20 + jsonLength + 8);
  const read = (accessorIndex, Type, width) => {
    const accessor = json.accessors[accessorIndex], view = json.bufferViews[accessor.bufferView];
    const offset = binary.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const count = accessor.count * width;
    return new Type(binary.buffer.slice(offset, offset + count * Type.BYTES_PER_ELEMENT));
  };
  const primitive = json.meshes[0].primitives[0];
  const indexType = json.accessors[primitive.indices].componentType === 5125 ? Uint32Array : Uint16Array;
  return {
    position: read(primitive.attributes.POSITION, Float32Array, 3),
    normal: read(primitive.attributes.NORMAL, Float32Array, 3),
    index: read(primitive.indices, indexType, 1),
  };
}

/** The sculpt's largest connected piece: the head with the ROCKBITE row. Triangles of vertex ids. */
function headTriangles({ position, index }) {
  const welded = new Int32Array(position.length / 3), seen = new Map();
  for (let i = 0; i < welded.length; i++) {
    const key = [0, 1, 2].map(axis => Math.round(position[i * 3 + axis] * 1e4)).join();
    if (!seen.has(key)) seen.set(key, seen.size);
    welded[i] = seen.get(key);
  }
  const parent = Int32Array.from({ length: seen.size }, (_, i) => i);
  const root = node => {
    while (parent[node] !== node) node = parent[node] = parent[parent[node]];
    return node;
  };
  for (let i = 0; i < index.length; i += 3) {
    const a = root(welded[index[i]]);
    parent[root(welded[index[i + 1]])] = a;
    parent[root(welded[index[i + 2]])] = a;
  }
  const islands = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const island = root(welded[index[i]]);
    if (!islands.has(island)) islands.set(island, []);
    islands.get(island).push([index[i], index[i + 1], index[i + 2]]);
  }
  return [...islands.values()].sort((a, b) => b.length - a.length)[0];
}

const unit = vector => {
  const length = Math.hypot(...vector) || 1;
  return vector.map(value => value / length);
};
const lerp = (from, to, amount) => from.map((value, axis) => value + (to[axis] - value) * amount);

/**
 * The part of the triangles on one side of a height, and the edge the cut leaves: pairs of new
 * vertices. A vertex is one object wherever it is used, so shared corners stay shared.
 */
function slice(sculpt, triangles, height, below) {
  const corners = new Map(), crossings = new Map();
  const corner = id => {
    if (!corners.has(id)) {
      corners.set(id, {
        id,
        p: [...sculpt.position.subarray(id * 3, id * 3 + 3)],
        n: [...sculpt.normal.subarray(id * 3, id * 3 + 3)],
      });
    }
    return corners.get(id);
  };
  const crossing = (a, b) => {
    const [low, high] = a.p[1] <= b.p[1] ? [a, b] : [b, a];
    const key = `${low.id}_${high.id}`;
    if (!crossings.has(key)) {
      const amount = (height - low.p[1]) / (high.p[1] - low.p[1]);
      crossings.set(key, { p: lerp(low.p, high.p, amount), n: unit(lerp(low.n, high.n, amount)) });
    }
    return crossings.get(key);
  };
  const kept = [], edge = [];
  for (const triangle of triangles) {
    const points = triangle.map(corner);
    const shape = [], cut = [];
    points.forEach((point, k) => {
      const next = points[(k + 1) % 3];
      const inside = point.p[1] <= height === below;
      if (inside) shape.push(point);
      if (inside === (next.p[1] <= height === below)) return;
      const made = crossing(point, next);
      shape.push(made);
      cut.push(made);
    });
    for (let k = 1; k + 1 < shape.length; k++) kept.push([shape[0], shape[k], shape[k + 1]]);
    if (cut.length === 2) edge.push(cut);
  }
  return { triangles: kept, edge };
}

/** Joins the pairs a cut leaves into closed outlines, each a list of vertices in order. */
function outlines(edge) {
  const neighbours = new Map();
  for (const [a, b] of edge) {
    for (const [from, to] of [[a, b], [b, a]]) {
      if (!neighbours.has(from)) neighbours.set(from, []);
      neighbours.get(from).push(to);
    }
  }
  const visited = new Set(), found = [];
  for (const start of neighbours.keys()) {
    if (visited.has(start)) continue;
    const outline = [];
    let at = start, previous;
    while (at && !visited.has(at)) {
      visited.add(at);
      outline.push(at);
      const next = neighbours.get(at).find(each => each !== previous && !visited.has(each));
      previous = at;
      at = next;
    }
    if (outline.length > 2) found.push(outline);
  }
  return found;
}

/** For each vertex of an outline, the level direction pointing out of the shape, lightly evened out. */
function outward(outline) {
  const count = outline.length;
  const middle = [0, 2].map(axis => outline.reduce((sum, vertex) => sum + vertex.p[axis], 0) / count);
  const raw = outline.map((vertex, i) => {
    const before = outline[(i + count - 1) % count].p, after = outline[(i + 1) % count].p;
    const [x, z] = unit([after[2] - before[2], before[0] - after[0]]);
    return (vertex.p[0] - middle[0]) * x + (vertex.p[2] - middle[1]) * z < 0 ? [-x, -z] : [x, z];
  });
  return raw.map((_, i) => unit([-2, -1, 0, 1, 2].reduce((sum, step) => {
    const each = raw[(i + step + count) % count];
    return [sum[0] + each[0], sum[1] + each[1]];
  }, [0, 0])));
}

/** A triangle wound to face the way its corners' normals point. */
function facing(a, b, c) {
  const u = a.p.map((value, axis) => b.p[axis] - value), v = a.p.map((value, axis) => c.p[axis] - value);
  const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const wanted = [0, 1, 2].map(axis => a.n[axis] + b.n[axis] + c.n[axis]);
  return face[0] * wanted[0] + face[1] * wanted[1] + face[2] * wanted[2] < 0 ? [a, c, b] : [a, b, c];
}

/**
 * Closes an outline: rings of triangles carry the surface on from the cut, then a flat cap.
 * `profile(vertex, amount)` gives, for one vertex of the outline and a position along the
 * rounding from 0 to 1, how far the ring has drawn in, its height, and the slope of the two.
 */
function finish(outline, profile, capNormal) {
  const count = outline.length, out = outward(outline), triangles = [];
  let ring = outline;
  for (let k = 1; k <= RINGS; k++) {
    const next = outline.map((vertex, i) => {
      const { inset, height, insetRate, heightRate } = profile(vertex, i, k / RINGS);
      // The surface normal is square to the direction the rounding travels in.
      const normal = unit([out[i][0] * heightRate, insetRate * Math.sign(capNormal[1]), out[i][1] * heightRate]);
      return { p: [vertex.p[0] - out[i][0] * inset, height, vertex.p[2] - out[i][1] * inset], n: normal };
    });
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      triangles.push(facing(ring[i], ring[j], next[j]), facing(ring[i], next[j], next[i]));
    }
    ring = next;
  }
  const centre = { p: [0, 1, 2].map(axis => ring.reduce((sum, vertex) => sum + vertex.p[axis], 0) / count), n: capNormal };
  const rim = ring.map(vertex => ({ p: vertex.p, n: capNormal }));
  for (let i = 0; i < count; i++) triangles.push(facing(centre, rim[i], rim[(i + 1) % count]));
  return triangles;
}

/** The values of `read` along an outline, evened out over neighbouring vertices. */
function evened(outline, read, reach) {
  const raw = outline.map(read), count = raw.length;
  return raw.map((_, i) => {
    let sum = 0;
    for (let step = -reach; step <= reach; step++) sum += raw[(i + step + count * reach) % count];
    return sum / (reach * 2 + 1);
  });
}

function buildRow(sculpt, triangles) {
  const lower = slice(sculpt, triangles, ROW_CUT, true);
  const rise = ROW_TOP - ROW_CUT;
  const tops = outlines(lower.edge).flatMap(outline => {
    // A thin stroke gets a smaller rounding, so its top keeps some width.
    const extent = axis => Math.max(...outline.map(vertex => vertex.p[axis])) - Math.min(...outline.map(vertex => vertex.p[axis]));
    const round = Math.min(ROW_ROUND, .375 * Math.min(extent(0), extent(2)));
    return finish(outline, (_, __, amount) => {
      const turn = amount * Math.PI / 2;
      return {
        inset: round * (1 - Math.cos(turn)), height: ROW_CUT + rise * Math.sin(turn),
        insetRate: round * Math.sin(turn), heightRate: rise * Math.cos(turn),
      };
    }, [0, 1, 0]);
  });
  return [...lower.triangles, ...tops];
}

function buildHead(sculpt, triangles) {
  const upper = slice(sculpt, triangles, HEAD_CUT, false);
  const drop = HEAD_CUT - HEAD_BOTTOM;
  const bases = outlines(upper.edge).flatMap(outline => {
    // How fast the head's surface is already drawing in as it comes down to the cut.
    const slopes = evened(outline, vertex => Math.min(1.2, Math.max(0, -vertex.n[1] / (Math.hypot(vertex.n[0], vertex.n[2]) || 1))), 4);
    return finish(outline, (_, i, amount) => {
      // A curve that leaves the cut along the head's own slope and arrives level at the base.
      const slope = slopes[i], total = slope * drop + HEAD_ROUND;
      const insets = [0, slope * drop * .5, total - .03, total], falls = [0, drop * .5, drop, drop];
      const bezier = values => (1 - amount) ** 3 * values[0] + 3 * (1 - amount) ** 2 * amount * values[1]
        + 3 * (1 - amount) * amount ** 2 * values[2] + amount ** 3 * values[3];
      const rate = values => 3 * (1 - amount) ** 2 * (values[1] - values[0])
        + 6 * (1 - amount) * amount * (values[2] - values[1]) + 3 * amount ** 2 * (values[3] - values[2]);
      return { inset: bezier(insets), height: HEAD_CUT - bezier(falls), insetRate: rate(insets), heightRate: rate(falls) };
    }, [0, -1, 0]);
  });
  return [...upper.triangles, ...bases];
}

/** Triangles of shared vertex objects, as flat arrays for one glTF mesh. */
function flatten(triangles) {
  const ids = new Map(), positions = [], normals = [], indices = [];
  for (const triangle of triangles) {
    for (const vertex of triangle) {
      if (!ids.has(vertex)) {
        ids.set(vertex, ids.size);
        positions.push(...vertex.p);
        normals.push(...vertex.n);
      }
      indices.push(ids.get(vertex));
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) };
}

function writeModel(meshes) {
  const chunks = [], bufferViews = [], accessors = [];
  let length = 0;
  const add = (array, target, type, componentType, bounds) => {
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: array.byteLength, target });
    accessors.push({ bufferView: bufferViews.length - 1, componentType, count: array.length / (type === 'VEC3' ? 3 : 1), type, ...bounds });
    chunks.push(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
    length += array.byteLength;
    return accessors.length - 1;
  };
  const gltfMeshes = meshes.map(({ name, positions, normals, indices }) => {
    const axis = (pick, offset) => {
      let value = positions[offset];
      for (let i = offset; i < positions.length; i += 3) value = pick(value, positions[i]);
      return value;
    };
    const bounds = { min: [0, 1, 2].map(offset => axis(Math.min, offset)), max: [0, 1, 2].map(offset => axis(Math.max, offset)) };
    return {
      name,
      primitives: [{
        attributes: { POSITION: add(positions, 34962, 'VEC3', 5126, bounds), NORMAL: add(normals, 34962, 'VEC3', 5126) },
        indices: add(indices, 34963, 'SCALAR', 5125),
      }],
    };
  });
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0', generator: 'tools/build-side-by-side-logo.mjs' },
    scene: 0,
    scenes: [{ nodes: meshes.map((_, i) => i) }],
    nodes: meshes.map(({ name }, i) => ({ name, mesh: i })),
    meshes: gltfMeshes, accessors, bufferViews, buffers: [{ byteLength: length }],
  }));
  const paddedJson = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const binary = Buffer.concat(chunks);
  const header = Buffer.alloc(12), jsonHeader = Buffer.alloc(8), binaryHeader = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + paddedJson.length + binary.length, 8);
  jsonHeader.writeUInt32LE(paddedJson.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  binaryHeader.writeUInt32LE(binary.length, 0);
  binaryHeader.writeUInt32LE(0x004e4942, 4);
  writeFileSync(OUTPUT, Buffer.concat([header, jsonHeader, paddedJson, binaryHeader, binary]));
}

const sculpt = readSculpt();
const triangles = headTriangles(sculpt);
const head = flatten(buildHead(sculpt, triangles)), rockbite = flatten(buildRow(sculpt, triangles));
writeModel([{ name: 'head', ...head }, { name: 'rockbite', ...rockbite }]);
console.log(`Sculpt head with lettering: ${triangles.length} triangles.`);
console.log(`Wrote ${OUTPUT}: head ${head.indices.length / 3} triangles, rockbite ${rockbite.indices.length / 3} triangles.`);
