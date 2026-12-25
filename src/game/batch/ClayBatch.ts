import { Color, MeshPhysicalNodeMaterial, TSL, Vector4, type BufferGeometry, type MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import { BatchPart, PartBatch } from './PartBatch';

/** What a material's colour and roughness were: shared by every part painted with it. */
export class ClayPaint {
  /** Multiplies the vertex colours. */
  readonly color = new Color(0xffffff);
  /** What pure white vertices take instead, when the paint is `wallPainted`. */
  readonly wall = new Color(0xffffff);
  constructor(public roughness: number, readonly wallPainted: boolean, readonly specular = 1) {}
}

export class ClayPart extends BatchPart {
  constructor(geometry: BufferGeometry, readonly paint: ClayPaint) { super(geometry); }
}

/** The values a custom shade may build on. Positions and normals are the part's own, before its transform. */
export interface ClayNodes {
  /** The paint colour, or the wall colour on a wall-painted part's white vertices. */
  base: Node<'vec3'>;
  position: Node<'vec3'>;
  normal: Node<'vec3'>;
}

/** Lit, vertex-coloured parts in one draw. Each part keeps its own paint. */
export class ClayBatch extends PartBatch<ClayPart, MeshPhysicalNodeMaterial> {
  private readonly tints: Vector4[];
  private readonly walls: Vector4[];

  /** `shade` adds what a plain painted surface does not have. It makes this batch a different material. */
  constructor(output: Node, capacity = 96, shade?: (material: MeshStandardNodeMaterial, clay: ClayNodes) => void) {
    super(new MeshPhysicalNodeMaterial({ vertexColors: true }), capacity,
      [{ name: 'normal', size: 3, fill: 0 }, { name: 'color', size: 3, fill: 1 }]);
    this.tints = Array.from({ length: capacity }, () => new Vector4(1, 1, 1, 1));
    this.walls = Array.from({ length: capacity }, () => new Vector4(1, 1, 1, 0));
    const { material } = this.mesh, { transform, index } = this;
    material.outputNode = output;
    material.positionNode = TSL.Fn(() => {
      TSL.normalLocal.assign(TSL.transformNormal(TSL.normalGeometry, transform));
      return transform.mul(TSL.vec4(TSL.positionGeometry, 1)).xyz;
    })();
    const tint = TSL.uniformArray<'vec4'>(this.tints).element(index);
    const wall = TSL.uniformArray<'vec4'>(this.walls).element(index);
    // White vertices of a wall-painted part take their pigment from the plaza walls.
    const isWall = TSL.attribute('color', 'vec3').dot(TSL.vec3(1)).greaterThanEqual(3);
    const base = TSL.varying(TSL.select(isWall, wall.rgb, tint.rgb));
    material.colorNode = base;
    material.roughnessNode = TSL.varying(tint.a);
    material.iorNode = TSL.float(1.5);
    material.specularColorNode = TSL.vec3(1);
    material.specularIntensityNode = TSL.varying(wall.a);
    shade?.(material, { base, position: TSL.positionGeometry, normal: TSL.normalGeometry });
  }

  paint(roughness: number, wallPainted = false) {
    return new ClayPaint(roughness, wallPainted);
  }

  part(geometry: BufferGeometry, paint: ClayPaint) {
    return this.add(new ClayPart(geometry, paint));
  }

  partsSince(start: number) { return this.parts.slice(start); }

  /** Station and manager lifetimes overlap. Replace only the parts owned by the caller. */
  replaceParts(old: readonly ClayPart[], next: readonly ClayPart[]) {
    if (!old.length && !next.length) return;
    const removed = new Set(old);
    const keep = this.parts.filter(part => !removed.has(part));
    if (keep.length + next.length > this.capacity) throw new Error('Shared clay part capacity exceeded');
    this.parts.length = 0;
    this.parts.push(...keep, ...next);
    this.build();
  }

  protected style(part: ClayPart, index: number) {
    const { color, wall, wallPainted, roughness } = part.paint, white = wallPainted ? wall : color;
    this.tints[index].set(color.r, color.g, color.b, roughness);
    this.walls[index].set(white.r, white.g, white.b, part.paint.specular);
  }
}
