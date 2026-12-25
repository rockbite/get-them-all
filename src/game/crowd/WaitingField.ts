import { Box3, DataTexture, FloatType, RedFormat, RGBAFormat, Vector3 } from 'three/webgpu';
import { limits } from '../settings';
import type { CrowdVisibility } from './CrowdVisibility';

// The people who cannot reach the door yet stand as a horde on the street side of the
// facade, packed in staggered arcs around the gate and pressing towards it. Each page is
// 32 neighbours on one arc, so a whole off-camera part of the crowd is rejected at once.
export const FIELD_PAGE = 32;
export const FIELD_WIDTH = 64;
/** Shoulder-to-shoulder spacing along an arc. Rows are hex-packed at √3/2 of it. */
export const FIELD_SPACING = .6;
const ROW = FIELD_SPACING * .866;
const WALL_CLEARANCE = .55;
const MAX_PAGES = Math.ceil(limits.crowdCount[1] / FIELD_PAGE) + 1024;
const TABLE_HEIGHT = Math.ceil(MAX_PAGES / FIELD_WIDTH);

export interface FieldShape {
  /** First row of the field, from the gate centre. */
  inner: number;
  /** Facade wall direction (radians, ground x/z) and its offset across the gate centre. */
  wallAngle: number;
  wallOffset: number;
}

/** Fill a ring's sectors in a spread order, so a partly filled outer row stays even. */
function sectorOrder(count: number, out: number[]) {
  out.length = 0;
  let step = Math.max(1, Math.round(count * .618));
  const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
  while (count > 1 && gcd(step, count) !== 1) step++;
  for (let q = 0; q < count; q++) out.push(q * step % count);
  return out;
}

export class WaitingField {
  allVisible = false;
  /** Visible page ids, in submission order. */
  readonly table = new Float32Array(FIELD_WIDTH * TABLE_HEIGHT);
  readonly tableTexture = new DataTexture(this.table, FIELD_WIDTH, TABLE_HEIGHT, RedFormat, FloatType);
  /** Per page: arc radius, first angle, angle step, ring index. */
  readonly pages = new Float32Array(4 * FIELD_WIDTH * TABLE_HEIGHT);
  readonly pageTexture = new DataTexture(this.pages, FIELD_WIDTH, TABLE_HEIGHT, RGBAFormat, FloatType);
  private bounds = new Float32Array(0);
  private leaves = 0;
  private pageCount = 0;
  private population = 0;
  private selected = 0;
  private lastPage = -1;
  private changed = false;
  private built = 0;
  private shape?: FieldShape;
  private outer = 0;
  private readonly box = new Box3();
  private readonly whole = new Box3();
  private readonly origin = new Vector3();
  private readonly order: number[] = [];

  constructor() {
    this.tableTexture.needsUpdate = true;
    this.pageTexture.needsUpdate = true;
  }

  /** Lay out enough pages for `population` people. Pages already laid out are reused. */
  configure(population: number, shape: FieldShape) {
    const same = this.shape && this.shape.inner === shape.inner && this.shape.wallAngle === shape.wallAngle &&
      this.shape.wallOffset === shape.wallOffset;
    if (same && this.population === population) return;
    if (!same) { this.built = 0; this.outer = 0; }
    this.shape = { ...shape };
    this.population = population;
    this.pageCount = Math.min(MAX_PAGES, Math.ceil(population / FIELD_PAGE));
    if (this.pageCount > this.built) this.build(this.pageCount);
    this.leaves = 2 ** Math.ceil(Math.log2(Math.max(1, this.pageCount)));
    if (this.bounds.length < 12 * this.leaves) this.bounds = new Float32Array(12 * this.leaves);
    const b = this.bounds;
    for (let p = 0; p < this.leaves; p++) {
      const node = 6 * (this.leaves + p);
      if (p < this.pageCount) b.set(this.leafBounds.subarray(6 * p, 6 * p + 6), node);
      else { b[node] = b[node + 1] = b[node + 2] = Infinity; b[node + 3] = b[node + 4] = b[node + 5] = -Infinity; }
    }
    for (let n = this.leaves - 1; n >= 1; n--) {
      const o = 6 * n, l = 12 * n, r = 12 * n + 6;
      for (let k = 0; k < 3; k++) {
        b[o + k] = Math.min(b[l + k], b[r + k]);
        b[o + 3 + k] = Math.max(b[l + 3 + k], b[r + 3 + k]);
      }
    }
  }

  private leafBounds = new Float32Array(0);

  /** Append arcs of pages, ring by ring, until `pageCount` pages exist. */
  private build(pageCount: number) {
    const shape = this.shape!;
    if (this.leafBounds.length < 6 * pageCount) {
      const grown = new Float32Array(6 * Math.min(MAX_PAGES, Math.max(pageCount, 2 * this.leafBounds.length / 6)));
      grown.set(this.leafBounds);
      this.leafBounds = grown;
    }
    // Street side: n·p ≥ c. The facade line passes through (0, offset) along wallAngle.
    const normal = Math.atan2(Math.cos(shape.wallAngle), -Math.sin(shape.wallAngle));
    const c = shape.wallOffset * Math.cos(shape.wallAngle) + WALL_CLEARANCE;
    let page = 0;
    for (let ring = 0; page < pageCount; ring++) {
      const r = shape.inner + ring * ROW;
      const half = Math.acos(Math.min(1, Math.max(-1, c / r)));
      const arc = 2 * half;
      const sectors = Math.max(1, Math.round(arc * r / FIELD_SPACING / FIELD_PAGE));
      const step = arc / (sectors * FIELD_PAGE);
      for (const sector of sectorOrder(sectors, this.order)) {
        if (page >= pageCount) break;
        if (page >= this.built) {
          const first = normal - half + sector * FIELD_PAGE * step;
          this.pages.set([r, first, step, ring], 4 * page);
          this.arcBounds(page, r, first, first + FIELD_PAGE * step);
        }
        page++;
      }
      this.outer = Math.max(this.outer, r);
    }
    this.built = pageCount;
    this.pageTexture.needsUpdate = true;
  }

  private arcBounds(page: number, r: number, a0: number, a1: number) {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i <= 6; i++) {
      const a = a0 + (a1 - a0) * i / 6;
      const x = r * Math.cos(a), z = r * Math.sin(a);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    // Arc sag between samples, positional jitter, then the widest figure and its contact stamp.
    const pad = r * (1 - Math.cos((a1 - a0) / 12)) + .3 + 1.9;
    this.leafBounds.set([minX - pad, -.2, minZ - pad, maxX + pad, 2.4, maxZ + pad], 6 * page);
  }

  private nodeBox(node: number) {
    const b = this.bounds, o = 6 * node;
    this.box.min.set(b[o], b[o + 1], b[o + 2]).add(this.origin);
    this.box.max.set(b[o + 3], b[o + 4], b[o + 5]).add(this.origin);
    return this.box;
  }

  select(view: CrowdVisibility, x: number, z: number) {
    this.origin.set(x, 0, z);
    this.allVisible = this.pageCount > 0 && view.containsBox(this.nodeBox(1));
    if (this.allVisible) return this.population;
    this.selected = 0;
    this.lastPage = -1;
    this.changed = false;
    if (this.pageCount) this.visit(1, view);
    if (this.changed) this.tableTexture.needsUpdate = true;
    const remainder = this.population % FIELD_PAGE;
    return this.selected * FIELD_PAGE - (remainder && this.lastPage === this.pageCount - 1 ? FIELD_PAGE - remainder : 0);
  }

  private visit(node: number, view: CrowdVisibility) {
    if (this.bounds[6 * node] === Infinity || !view.intersects(this.nodeBox(node))) return;
    if (node < this.leaves) {
      this.visit(node * 2, view);
      this.visit(node * 2 + 1, view);
      return;
    }
    const page = node - this.leaves;
    if (this.table[this.selected] !== page) {
      this.table[this.selected] = page;
      this.changed = true;
    }
    this.selected++;
    this.lastPage = page;
  }

  /** Local bounds of the whole field, or undefined while nobody is waiting. */
  get localBounds() {
    if (!this.pageCount) return undefined;
    const b = this.bounds;
    this.whole.min.set(b[6], b[7], b[8]);
    this.whole.max.set(b[9], b[10], b[11]);
    return this.whole;
  }

  get extent() { return this.pageCount ? this.outer + 2 : 0; }

  dispose() {
    this.tableTexture.dispose();
    this.pageTexture.dispose();
  }
}
