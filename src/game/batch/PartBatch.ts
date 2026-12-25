import {
  BufferAttribute, BufferGeometry, Matrix4, Mesh, Object3D, TSL, type Node, type NodeMaterial,
} from 'three/webgpu';

/** A transform in the scene whose geometry is drawn by its batch. Move, hide and parent it like a mesh. */
export class BatchPart extends Object3D {
  /** Set after rewriting the geometry's vertices in place. The vertex count must stay the same. */
  needsUpdate = false;
  constructor(public geometry: BufferGeometry) { super(); }
}

interface Stream { name: string; size: number; fill: number }

const collapsed = new Matrix4().makeScale(0, 0, 0);
const toBatch = new Matrix4();

function shown(part: Object3D) {
  for (let node: Object3D | null = part; node; node = node.parent) if (!node.visible) return false;
  return true;
}

/**
 * Draws many rigid parts that share one material in a single call.
 *
 * The parts' geometry is merged once. Each vertex carries the index of its part, and the
 * vertex shader looks its transform up in a table that is refreshed before every draw. A
 * hidden part collapses to a point. The batch never changes which pixels a part produces:
 * anything that needs another shader belongs in another batch or its own mesh.
 */
export abstract class PartBatch<P extends BatchPart, M extends NodeMaterial = NodeMaterial> {
  readonly mesh: Mesh<BufferGeometry, M>;
  protected readonly parts: P[] = [];
  private readonly transforms: Matrix4[];
  /** Where each part's vertices sit in the merged buffers, by part index. */
  private readonly spans: { start: number; count: number }[] = [];
  /** The part index of the current vertex. */
  protected readonly index: Node<'int'>;
  /** The current part's transform into the batch mesh's own space. */
  protected readonly transform: Node<'mat4'>;

  protected constructor(material: M, protected readonly capacity: number, private readonly streams: Stream[]) {
    this.transforms = Array.from({ length: capacity }, () => new Matrix4());
    this.index = TSL.attribute('part', 'float').toInt();
    this.transform = TSL.uniformArray<'mat4'>(this.transforms).element(this.index);
    this.mesh = new Mesh(new BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.onBeforeRender = () => this.pose();
  }

  get size() { return this.parts.length; }

  /** Register a part. It is drawn from the next `build`. */
  add(part: P) {
    if (this.parts.length === this.capacity) throw new Error(`A part batch holds at most ${this.capacity} parts`);
    this.parts.push(part);
    return part;
  }

  /** Drop every part registered after the first `count`, and rebuild without them. */
  truncate(count: number) {
    this.parts.length = count;
    this.build();
  }

  /** The order the parts are drawn in. Their table index never changes. */
  protected drawOrder(): readonly P[] { return this.parts; }

  /** Write the part's shading values into the batch's tables. */
  protected abstract style(part: P, index: number): void;

  /** Merge the parts. Call it once they are all registered, and again after replacing a part's geometry. */
  build() {
    const order = this.drawOrder();
    let vertexCount = 0, indexCount = 0;
    for (const { geometry } of order) {
      const count = geometry.getAttribute('position')?.count ?? 0;
      vertexCount += count;
      indexCount += geometry.index?.count ?? count;
    }
    const position = new Float32Array(vertexCount * 3), owner = new Float32Array(vertexCount);
    const extra = this.streams.map(stream => new Float32Array(vertexCount * stream.size));
    const indices = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    let vertex = 0, cursor = 0;
    this.spans.length = 0;
    for (const part of order) {
      const source = part.geometry, count = source.getAttribute('position')?.count ?? 0;
      if (!count) continue;
      copy(source.getAttribute('position'), position, vertex, count, 3, 0);
      this.streams.forEach((stream, i) => copy(source.getAttribute(stream.name), extra[i], vertex, count, stream.size, stream.fill));
      owner.fill(this.parts.indexOf(part), vertex, vertex + count);
      this.spans[this.parts.indexOf(part)] = { start: vertex, count };
      part.needsUpdate = false;
      if (source.index) for (let i = 0; i < source.index.count; i++) indices[cursor++] = vertex + source.index.getX(i);
      else for (let i = 0; i < count; i++) indices[cursor++] = vertex + i;
      vertex += count;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('part', new BufferAttribute(owner, 1));
    this.streams.forEach((stream, i) => geometry.setAttribute(stream.name, new BufferAttribute(extra[i], stream.size)));
    geometry.setIndex(new BufferAttribute(indices, 1));
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
    this.mesh.visible = indexCount > 0;
  }

  private pose() {
    toBatch.copy(this.mesh.matrixWorld).invert();
    for (let i = 0; i < this.parts.length; i++) {
      const part = this.parts[i];
      if (part.needsUpdate) this.refresh(part, i);
      if (shown(part)) this.transforms[i].multiplyMatrices(toBatch, part.matrixWorld);
      else this.transforms[i].copy(collapsed);
      this.style(part, i);
    }
  }

  /** Copy one part's rewritten vertices over its own stretch of the merged buffers. */
  private refresh(part: P, index: number) {
    part.needsUpdate = false;
    const span = this.spans[index], source = part.geometry;
    if (!span) return;
    if (source.getAttribute('position').count !== span.count) throw new Error('A batch part changed its vertex count. Build the batch again.');
    const write = (name: string, size: number, fill: number) => {
      const target = this.mesh.geometry.getAttribute(name) as BufferAttribute;
      copy(source.getAttribute(name), target.array as Float32Array, span.start, span.count, size, fill);
      target.addUpdateRange(span.start * size, span.count * size);
      target.needsUpdate = true;
    };
    write('position', 3, 0);
    for (const stream of this.streams) write(stream.name, stream.size, stream.fill);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

type Source = ReturnType<BufferGeometry['getAttribute']> | undefined;

/** Append one attribute as floats. A missing attribute or component takes `fill`. */
function copy(source: Source, target: Float32Array, vertex: number, count: number, size: number, fill: number) {
  const offset = vertex * size;
  if (!source) {
    target.fill(fill, offset, offset + count * size);
    return;
  }
  if (source instanceof BufferAttribute && source.array instanceof Float32Array && !source.normalized && source.itemSize === size) {
    target.set(source.array.subarray(0, source.count * size), offset);
    return;
  }
  for (let i = 0; i < source.count; i++) {
    for (let c = 0; c < size; c++) target[offset + i * size + c] = c < source.itemSize ? source.getComponent(i, c) : fill;
  }
}
