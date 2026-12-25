import {
  BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter, MeshBasicNodeMaterial, RedFormat,
  TSL, Vector4, type Node,
} from 'three/webgpu';
import { BatchPart, PartBatch } from './PartBatch';

/** A flat translucent mark on the ground. Its vertex alpha shapes it. */
export class DecalPart extends BatchPart {
  readonly color = new Color(0x59422b);
  opacity = 1;
  /** For a swept ground stroke, UV.x runs from start to end and UV.y measures signed distance in half-stroke widths. */
  sweepProgress?: number;
  constructor(geometry: BufferGeometry, readonly order = 0) { super(geometry); }
  dispose() { this.geometry.dispose(); }
}

/** Side of a square shade map, in texels. */
export const shadeMapSize = 128;
const mapColumns = 4, mapRows = 2;

/**
 * Unlit ground marks in one blended draw. Parts with a higher `order` are drawn over the others.
 * A mark is shaped by its vertex alpha. A few may instead show a baked shade map from the shared sheet.
 */
export class DecalBatch extends PartBatch<DecalPart, MeshBasicNodeMaterial> {
  private readonly styles: Vector4[];
  private sorted?: DecalPart[];
  private readonly sheet = new DataTexture(new Uint8Array(shadeMapSize * mapColumns * shadeMapSize * mapRows),
    shadeMapSize * mapColumns, shadeMapSize * mapRows, RedFormat);
  /** The part showing each cell of the sheet. */
  private readonly cells: (DecalPart | undefined)[] = Array(mapColumns * mapRows).fill(undefined);

  constructor(output: Node, layer: 'ground' | 'shadows', capacity = 64) {
    super(new MeshBasicNodeMaterial({
      transparent: true, vertexColors: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
    }), capacity, [{ name: 'color', size: 4, fill: 1 }, { name: 'uv', size: 2, fill: -1 }]);
    this.sheet.magFilter = this.sheet.minFilter = LinearFilter;
    this.styles = Array.from({ length: capacity }, () => new Vector4());
    this.mesh.renderOrder = layer === 'ground' ? -1 : 1;
    const { material } = this.mesh;
    material.outputNode = output;
    material.positionNode = this.transform.mul(TSL.vec4(TSL.positionGeometry, 1)).xyz;
    const style = TSL.varying(TSL.uniformArray<'vec4'>(this.styles).element(this.index));
    material.colorNode = style.rgb;
    // Unmapped marks carry -1 in both texture coordinates.
    const uv = TSL.attribute('uv', 'vec2');
    const markOpacity = style.a.mul(TSL.select(uv.x.lessThan(0), 1, TSL.texture(this.sheet, uv).r));
    material.opacityNode = markOpacity;
    if (layer === 'ground') {
      // The fraction of a pixel covered by the stripe keeps even a subpixel stroke translucent at grazing angles.
      const pixel = TSL.fwidth(uv.y).max(.8);
      const lo = uv.y.sub(pixel.mul(.5)).max(-1);
      const hi = uv.y.add(pixel.mul(.5)).min(1);
      const coverage = hi.sub(lo).max(0).div(pixel);
      const tip = style.a.negate().sub(1);
      const feather = TSL.fwidth(uv.x).max(.0001);
      const ahead = TSL.smoothstep(tip.sub(feather), tip.add(feather), uv.x);
      const strokeOpacity = coverage.mul(TSL.mix(.56, .18, ahead));
      material.opacityNode = TSL.select(style.a.lessThan(0), strokeOpacity, markOpacity);
    }
  }

  /**
   * Make `part` a square of side `extent` showing `shade`: one byte per texel, `shadeMapSize` to a side,
   * with the first row at the +Z edge. Build the batch afterwards.
   */
  map(part: DecalPart, shade: Uint8Array, extent: number) {
    let cell = this.cells.indexOf(part);
    if (cell < 0) cell = this.cells.indexOf(undefined);
    if (cell < 0) throw new Error(`A decal batch holds at most ${this.cells.length} shade maps`);
    this.cells[cell] = part;
    const size = shadeMapSize, width = size * mapColumns, x0 = cell % mapColumns * size, y0 = Math.floor(cell / mapColumns) * size;
    const pixels = this.sheet.image.data as Uint8Array;
    for (let y = 0; y < size; y++) pixels.set(shade.subarray(y * size, (y + 1) * size), (y0 + y) * width + x0);
    this.sheet.needsUpdate = true;
    // The corners sit on the centres of the outer texels, so a neighbouring cell never bleeds in.
    const half = extent / 2 * (1 - 1 / size);
    const u = [(x0 + .5) / width, (x0 + size - .5) / width];
    const v = [(y0 + .5) / (size * mapRows), (y0 + size - .5) / (size * mapRows)];
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-half, 0, half, half, 0, half, -half, 0, -half, half, 0, -half], 3));
    geometry.setAttribute('uv', new Float32BufferAttribute([u[0], v[0], u[1], v[0], u[0], v[1], u[1], v[1]], 2));
    geometry.setIndex([0, 1, 3, 0, 3, 2]);
    part.geometry.dispose();
    part.geometry = geometry;
  }

  part(geometry: BufferGeometry, order = 0) {
    return this.add(new DecalPart(geometry, order));
  }

  override add(part: DecalPart) {
    this.sorted = undefined;
    return super.add(part);
  }

  override truncate(count: number) {
    this.sorted = undefined;
    for (const [cell, part] of this.cells.entries()) if (part && this.parts.indexOf(part) >= count) this.cells[cell] = undefined;
    super.truncate(count);
  }

  override dispose() {
    super.dispose();
    this.sheet.dispose();
  }

  protected drawOrder() {
    return this.sorted ??= this.parts.slice().sort((a, b) => a.order - b.order);
  }

  protected style(part: DecalPart, index: number) {
    const { color, opacity } = part;
    // Negative alpha encodes a sweep in the existing per-part uniform. All ordinary marks use their opacity.
    this.styles[index].set(color.r, color.g, color.b, part.sweepProgress === undefined ? opacity : -1 - part.sweepProgress);
  }
}

/**
 * An ellipse on the ground whose alpha depends only on the distance from its centre.
 * `alpha` takes that distance as a fraction of the radius. `rings` lists the fractions to sample.
 */
export function radialDecal(radiusX: number, radiusZ: number, rings: readonly number[], alpha: (t: number) => number) {
  const segments = 48, positions = [0, 0, 0], colors = [1, 1, 1, alpha(0)], indices: number[] = [];
  for (const [r, t] of rings.entries()) {
    for (let s = 0; s < segments; s++) {
      const angle = s / segments * Math.PI * 2;
      positions.push(Math.cos(angle) * radiusX * t, 0, Math.sin(angle) * radiusZ * t);
      colors.push(1, 1, 1, alpha(t));
      const a = 1 + r * segments + s, b = 1 + r * segments + (s + 1) % segments;
      if (r === 0) indices.push(0, a, b);
      else indices.push(a - segments, a, b, a - segments, b, b - segments);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  return geometry;
}
