import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicNodeMaterial, TSL,
  Vector3, type Matrix4, type Node } from 'three/webgpu';
import atlas from '../../../assets/runtime/managers/field-cards.json';

interface Edge {
  from: Vector3;
  delta: Vector3;
  joint: number;
  first: Vector3;
  second?: Vector3;
  faces: number;
}

/** The packed field rig is rigid per triangle. Recover adjacency across the split
 * vertices used for hard normals and paint seams, once when an outfit streams in. */
export function fieldEdges(geometry: BufferGeometry) {
  const positions = geometry.getAttribute('position'), joints = geometry.getAttribute('skinIndex');
  const points: Vector3[] = [], vertex: number[] = [], welded = new Map<string, number>();
  for (let i = 0; i < positions.count; i++) {
    const p = new Vector3().fromBufferAttribute(positions, i);
    const key = [joints.getX(i), p.x, p.y, p.z].join('/');
    let index = welded.get(key);
    if (index === undefined) { index = points.length; points.push(p); welded.set(key, index); }
    vertex.push(index);
  }
  const edges = new Map<number, Edge>(), indices = geometry.index!;
  for (let i = 0; i < indices.count; i += 3) {
    const ids = [vertex[indices.getX(i)], vertex[indices.getX(i + 1)], vertex[indices.getX(i + 2)]];
    for (let j = 0; j < 3; j++) {
      const a = Math.min(ids[j], ids[(j + 1) % 3]), b = Math.max(ids[j], ids[(j + 1) % 3]);
      const from = points[a], delta = points[b].clone().sub(from);
      const side = delta.clone().cross(points[ids[(j + 2) % 3]].clone().sub(from));
      if (side.lengthSq() < 1e-18) continue;
      const key = a * points.length + b, edge = edges.get(key);
      if (edge) { edge.second = side; edge.faces++; }
      else edges.set(key, { from, delta, joint: joints.getX(indices.getX(i)), first: side, faces: 1 });
    }
  }
  return [...edges.values()];
}

const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const quadIndices = [0, 1, 2, 0, 2, 3];

/** One instanced draw paints the union of black capsules, then the union of
 * white capsules. The actual body covers the interior. Only silhouette edges
 * enter the index buffer, including the open edges of hats and clothing. */
export class FieldSilhouette {
  readonly mesh;
  private outlines: readonly Edge[][] = [];
  private readonly toCamera = new Vector3();

  constructor(transform: Node<'mat4'>, mask: Node<'bool'>, unit: number) {
    const material = new MeshBasicNodeMaterial({ side: DoubleSide, depthWrite: false, alphaToCoverage: true });
    const pos = transform.mul(TSL.vec4(TSL.positionGeometry, 1)).xyz;
    const delta = transform.mul(TSL.vec4(TSL.attribute('edgeDelta', 'vec3'), 0)).xyz;
    const screen = TSL.cameraViewMatrix.mul(TSL.vec4(delta, 0)).xy;
    const length = screen.length(), dir = screen.div(length.max(.000001));
    const corner = TSL.attribute('corner', 'vec2');
    const outer = TSL.instanceIndex.equal(0);
    const radius = TSL.select(outer, atlas.outline.outerRadius, atlas.outline.whiteRadius).mul(unit);
    // Include a pixel of support beyond the circle for subpixel edge coverage.
    const pad = radius.add(TSL.float(2).div(TSL.cameraProjectionMatrix.mul(TSL.vec4(0, 1, 0, 0)).y.mul(TSL.screenSize.y)));
    const offset = dir.mul(corner.x).add(TSL.vec2(dir.y.negate(), dir.x).mul(corner.y)).mul(pad);
    material.positionNode = pos.add(TSL.cameraWorldMatrix.mul(TSL.vec4(offset, 0, 0)).xyz);
    const uv = TSL.varying(TSL.vec2(TSL.select(corner.x.greaterThan(0), length.add(pad), pad.negate()), corner.y.mul(pad)));
    const along = uv.x.negate().max(uv.x.sub(TSL.varying(length))).max(0);
    const dist = TSL.vec2(along, uv.y).length();
    const coverage = TSL.varying(radius).sub(dist).div(TSL.fwidth(dist).max(.00001)).add(.5).saturate();
    material.colorNode = TSL.varying(TSL.select(outer, TSL.color(0x101010), TSL.color(0xffffff)));
    material.opacityNode = coverage;
    material.maskNode = mask.and(coverage.greaterThan(0));
    this.mesh = new Mesh(new BufferGeometry(), material);
    this.mesh.count = 2;
    this.mesh.name = 'Close manager outlines';
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = this.mesh.visible = false;
  }

  bind(outlines: Edge[][], joints: number) {
    this.outlines = outlines;
    const count = outlines.reduce((sum, edges) => sum + edges.length, 0) * 4;
    const positions = new Float32Array(count * 3), deltas = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2), bones = new Float32Array(count);
    let v = 0;
    outlines.forEach((edges, slot) => {
      for (const { from, delta, joint } of edges) {
        for (const [x, y] of corners) {
          const offset = x > 0 ? 1 : 0;
          positions[v * 3] = from.x + delta.x * offset;
          positions[v * 3 + 1] = from.y + delta.y * offset;
          positions[v * 3 + 2] = from.z + delta.z * offset;
          delta.toArray(deltas, v * 3);
          uv[v * 2] = x;
          uv[v * 2 + 1] = y;
          bones[v++] = slot * joints + joint;
        }
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3));
    g.setAttribute('edgeDelta', new BufferAttribute(deltas, 3));
    g.setAttribute('corner', new BufferAttribute(uv, 2));
    g.setAttribute('fieldBone', new BufferAttribute(bones, 1));
    g.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(count / 4 * 6) : new Uint16Array(count / 4 * 6), 1).setUsage(DynamicDrawUsage));
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }

  update(view: Matrix4, palette: Matrix4[], directions: Vector3[], joints: number) {
    this.toCamera.setFromMatrixColumn(view, 2);
    for (let i = 0; i < this.outlines.length * joints; i++) {
      const m = palette[i].elements, { x, y, z } = this.toCamera;
      directions[i].set(
        m[0] * x + m[1] * y + m[2] * z,
        m[4] * x + m[5] * y + m[6] * z,
        m[8] * x + m[9] * y + m[10] * z,
      );
    }
    const geometry = this.mesh.geometry, index = geometry.index!;
    let base = 0, count = 0, first = Infinity, end = 0;
    for (let slot = 0; slot < this.outlines.length; slot++) {
      for (const edge of this.outlines[slot]) {
        const direction = directions[slot * joints + edge.joint];
        // Two incident triangles projecting to opposite sides fill the edge.
        if (edge.faces !== 2 || edge.first.dot(direction) * edge.second!.dot(direction) >= 0) {
          if (index.array[count + 1] !== base + 1) {
            for (let j = 0; j < quadIndices.length; j++) index.array[count + j] = base + quadIndices[j];
            first = Math.min(first, count);
            end = count + quadIndices.length;
          }
          count += quadIndices.length;
        }
        base += 4;
      }
    }
    geometry.setDrawRange(0, count);
    if (first < end) {
      index.addUpdateRange(first, end - first);
      index.needsUpdate = true;
    }
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
