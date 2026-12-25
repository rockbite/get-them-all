import type { HarborChannels } from './HarborChannels';
import { gateAxis } from '../gate/GateContact';

export interface ShoreSection {
  depth: number;
  left: number;
  right: number;
}
export interface HarborProp {
  kind: string;
  depth: number;
  side: number;
  yaw: number;
}
export interface HarborSpec {
  water: string;
  paving?: string;
  terraced?: {
    dryApron: number;
    transition: number;
    bridgeHalfWidth: number;
    streetHalfWidth?: number;
    treadBevel?: number;
    squareStart: number;
    squareFlare: number;
    endRetreat: number;
    canalHeight: number;
    freeboard: number;
    midRise?: number;
    profile: number[][];
  };
  shore: ShoreSection[];
  props: HarborProp[];
}

export const wadingHeight = -0.42;

export { harborProps } from './harborProps';
export const fleetPaints = {
  Coral: '#ed6046',
  Saffron: '#e9a426',
  Azure: '#287be0',
  Jade: '#259781',
  Plum: '#895cb0',
  Poppy: '#d54655',
  Lagoon: '#2faac0',
  Marigold: '#ee812b',
  Fern: '#7fa54b',
  Indigo: '#535eac',
};

// The profile controls height and drainage. Its five intervals alternate paving and bevels.
function treadDistance(profile: number[][], level: number, tread: number, bevel: number, crown: number) {
  if (level <= 0) return 0;
  const a = profile[1][0], b = profile[2][0], c = profile[3][0], d = profile[4][0];
  if (level <= a) return tread * level / a;
  if (level <= b) return tread + bevel * (level - a) / (b - a);
  if (level <= c) return tread + bevel + tread * (level - b) / (c - b);
  if (level <= d) return 2 * tread + bevel + bevel * (level - c) / (d - c);
  return 2 * (tread + bevel) + crown * (level - d) / (1 - d);
}

/** Shore coordinates use the same side and depth axes as the station slots. */
export class HarborGround {
  radius = 0;
  private waterLevel = 0;
  private exposedLevel = 0;
  private readonly upperEnd: number;
  private readonly middleEnd: number;
  private exposedEnd: number;
  get tide() { return this.waterLevel; }
  set tide(value: number) {
    this.waterLevel = value;
    const road = this.spec.terraced;
    const start = road?.freeboard ?? 0;
    const t = Math.max(0, (value-start)/(1-start));
    // The ends of the square and the two sides flood together. Author the
    // halfway shoreline independently of the clock and sample it once per tide change.
    const mid = road?.midRise ?? .5;
    this.exposedLevel = t<=.5 ? 2*t*mid : mid+2*(t-.5)*(1-mid);
    this.exposedEnd = this.frontAt(this.exposedLevel);
  }
  channels?: HarborChannels;
  // Six edges per depth slice: upper, middle and currently exposed pavement.
  // Built per layout/tide so packed rows and sleeping passengers only interpolate neighboring bounds.
  private readonly roadEdges?: Float32Array;
  private roadRadius = -1;
  private sampledLevel = -1;
  private readonly waterEdges: Float64Array;
  private edgeTide = -1;
  private edgeRadius = -1;
  constructor(readonly spec: HarborSpec) {
    this.exposedEnd = this.frontAt(0);
    this.upperEnd = this.frontAt(spec.terraced?.profile[4][0] ?? 0);
    this.middleEnd = this.frontAt(spec.terraced?.profile[2][0] ?? 0);
    this.waterEdges = new Float64Array(spec.shore.length * 2);
    if (spec.terraced)
      this.roadEdges = new Float32Array(6 * (Math.ceil(Math.max(0, spec.shore.at(-1)!.depth) * 8) + 2));
  }

  // Leave space around the expanding wheel while its station origins advance along the axis.
  bank(row: ShoreSection, edge: 'left' | 'right') {
    const clearance = Math.max(0, this.radius - 3) * Math.min(1, Math.max(0, 1 - row.depth / 4));
    return row[edge] + (edge === 'left' ? -clearance : clearance);
  }

  point(side: number, depth: number) {
    return {
      x: gateAxis.z * side + gateAxis.x * (depth + this.radius),
      z: -gateAxis.x * side + gateAxis.z * (depth + this.radius),
    };
  }

  get closedEnd() {
    const end = this.spec.shore.at(-1)!;
    return end.left === end.right;
  }

  /** The two lower roads extend beyond the bridge nose. The flood reaches their ends first. */
  frontAt(level: number) {
    const end = this.spec.shore.at(-1)!.depth;
    const road = this.spec.terraced;
    if (!road || !this.closedEnd || level === 0) return end;
    const run = Math.max(0, end - 5) * road.endRetreat;
    if (road.treadBevel === undefined) return end - run * level;
    const bevel = Math.min(road.treadBevel, run / 5);
    const tread = (run - 2 * bevel) / 3;
    return end - treadDistance(road.profile, level, tread, bevel, tread);
  }

  get roadTide() {
    return this.exposedLevel;
  }
  get waterY() {
    const road = this.spec.terraced;
    if (!road) return this.tide * 0.23;
    const levels = road.profile;
    if (this.tide < road.freeboard)
      return road.canalHeight + ((levels[0][1] - road.canalHeight) * this.tide) / road.freeboard;
    const tide = this.roadTide;
    for (let i = 1; i < levels.length; i++) {
      const [t, y] = levels[i],
        [a, h] = levels[i - 1];
      if (tide <= t) return h + ((y - h) * (tide - a)) / (t - a);
    }
    return levels.at(-1)![1];
  }

  private leftBank = 0;
  private rightBank = 0;

  // The outer banks lie low. At peak water the center ridge keeps 12% of the quay,
  // and the upper apron stays high enough for the wheel and its wall managers.
  waterBank(row: ShoreSection, edge: 'left' | 'right', level = this.tide) {
    const bank = this.bank(row, edge);
    const center = (row.left + row.right) * 0.5;
    const slope = Math.min(1, Math.max(0, (row.depth - 2.6) / 4));
    return bank + (center - bank) * 0.88 * slope * level;
  }

  /** The paving mesh, waterline and passengers use the same nested road outlines. */
  contour(depth: number, edge: 'left' | 'right', level: number) {
    this.sampleBanks(depth);
    return this.contourBank(depth, edge, level);
  }

  private contourBank(depth: number, edge: 'left' | 'right', level: number) {
    const center = (this.leftBank + this.rightBank) / 2;
    const outer = edge === 'left' ? this.leftBank : this.rightBank;
    const road = this.spec.terraced!;
    const shoulder = Math.min(1, Math.max(0, (depth - road.dryApron) / road.transition));
    const front = this.frontAt(level);
    const nose = this.closedEnd ? Math.min(1, Math.max(0, (front - depth) / 0.65)) : 1;
    const half = Math.abs(outer - center);
    // Straight raised carriageway between the berths. The riverfront square beyond it can widen.
    const crest = Math.min(
      half,
      road.bridgeHalfWidth + Math.max(0, depth - road.squareStart) * road.squareFlare
    );
    let section: number;
    if (road.treadBevel !== undefined) {
      // Across both banks there are five clear strips and four short risers.
      // The upper deck spans the centerline, so each bank contributes half of that tread.
      const bevel = Math.min(road.treadBevel, half / 10);
      const tread = (2 * half - 4 * bevel) / 5;
      const crownRun = Math.max(tread * .05, tread / 2 - crest);
      section = half - treadDistance(road.profile, level, tread, bevel, crownRun);
    } else {
      const street = Math.max(half, road.streetHalfWidth ?? half);
      section = Math.min(street + (crest - street) * level, half + (crest - half) * level * .25);
    }
    const width = half + (section - half) * shoulder;
    return center + (edge === 'left' ? -1 : 1) * width * nose;
  }

  private sampleRoad(depth: number, level: number) {
    this.sampleBanks(depth);
    const left = this.contourBank(depth, 'left', level);
    const right = this.contourBank(depth, 'right', level);
    this.leftBank = left;
    this.rightBank = right;
  }

  private readRoad(depth: number, pair: number) {
    const data = this.roadEdges!;
    const resize = this.roadRadius !== this.radius;
    if (resize || (pair === 4 && this.sampledLevel !== this.tide)) {
      const level = this.roadTide;
      for (let row = 0; row < data.length; row += 6) {
        const d = row / 48;
        if (resize) {
          this.sampleRoad(d, this.spec.terraced!.profile[4][0]);
          data[row] = this.leftBank;
          data[row + 1] = this.rightBank;
          this.sampleRoad(d, this.spec.terraced!.profile[2][0]);
          data[row + 2] = this.leftBank;
          data[row + 3] = this.rightBank;
        }
        this.sampleRoad(d, level);
        data[row + 4] = this.leftBank;
        data[row + 5] = this.rightBank;
      }
      this.roadRadius = this.radius;
      this.sampledLevel = this.tide;
    }
    const row = Math.max(0, Math.min(data.length / 6 - 2, depth * 8));
    const i = Math.floor(row),
      blend = row - i,
      at = i * 6 + pair;
    this.leftBank = data[at] + (data[at + 6] - data[at]) * blend;
    this.rightBank = data[at + 1] + (data[at + 7] - data[at + 1]) * blend;
  }

  /** The standing height of each nearly level road, relative to the upper gate plaza. */
  streetHeight(x: number, z: number) {
    const depth = x * gateAxis.x + z * gateAxis.z - this.radius;
    const road = this.spec.terraced!;
    if (depth <= road.dryApron) return 0;
    const side = x * gateAxis.z - z * gateAxis.x;
    this.readRoad(depth, 0);
    if (depth < this.upperEnd && side >= this.leftBank && side <= this.rightBank) return 0;
    this.readRoad(depth, 2);
    return depth < this.middleEnd && side >= this.leftBank && side <= this.rightBank
      ? road.profile[3][1]
      : road.profile[1][1];
  }

  private sampleBanks(depth: number, flooded = false) {
    if (flooded && this.spec.terraced) {
      const road = this.spec.terraced, level = this.roadTide;
      // Preserve the exact corners where the protected apron and the front steps meet the canal.
      if ((!level && depth < this.frontAt(0)-.65) || depth <= road.dryApron) this.sampleBanks(depth);
      else if (depth < road.dryApron+road.transition || depth > this.exposedEnd-1)
        this.sampleRoad(depth,level);
      else this.readRoad(depth,4);
      return;
    }
    const rows = this.spec.shore;
    let lo = 0,
      hi = rows.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (rows[mid].depth < depth) lo = mid + 1;
      else hi = mid;
    }
    const b = rows[lo],
      a = rows[Math.max(0, lo - 1)];
    const t = a === b ? 0 : Math.min(1, (depth - a.depth) / (b.depth - a.depth));
    if (flooded && this.tide > 0) {
      if (this.edgeRadius !== this.radius || this.edgeTide !== this.tide) {
        for (let i = 0; i < rows.length; i++) {
          this.waterEdges[i * 2] = this.waterBank(rows[i], 'left');
          this.waterEdges[i * 2 + 1] = this.waterBank(rows[i], 'right');
        }
        this.edgeRadius = this.radius;
        this.edgeTide = this.tide;
      }
      const ax = Math.max(0, lo - 1) * 2,
        bx = lo * 2;
      this.leftBank = this.waterEdges[ax] * (1 - t) + this.waterEdges[bx] * t;
      this.rightBank = this.waterEdges[ax + 1] * (1 - t) + this.waterEdges[bx + 1] * t;
      return;
    }
    this.leftBank = this.bank(a, 'left') * (1 - t) + this.bank(b, 'left') * t;
    this.rightBank = this.bank(a, 'right') * (1 - t) + this.bank(b, 'right') * t;
  }

  isDry(x: number, z: number, margin = 0) {
    const depth = x * gateAxis.x + z * gateAxis.z - this.radius;
    if (depth > this.spec.shore.at(-1)!.depth && this.closedEnd) return false;
    const side = x * gateAxis.z - z * gateAxis.x;
    if (this.spec.terraced && this.closedEnd && depth > this.frontAt(0) - 0.65) this.sampleRoad(depth, 0);
    else this.sampleBanks(depth);
    return side >= this.leftBank + margin && side <= this.rightBank - margin;
  }

  edgeAt(depth: number, edge: 'left' | 'right') {
    this.sampleBanks(depth, true);
    return edge === 'left' ? this.leftBank : this.rightBank;
  }

  floodplainHeight(side: number) {
    // The exterior street continues the lowest tread, with a gentle fall away from the bridge.
    return this.spec.terraced!.profile[0][1] - .008 - .18*Math.min(1,Math.abs(side)/20);
  }

  insideChannelExtent(x: number, z: number) {
    if (!this.channels) return true;
    const depth = x * gateAxis.x + z * gateAxis.z - this.radius;
    const side = x * gateAxis.z - z * gateAxis.x,
      sign = side < 0 ? -1 : 1;
    if (this.spec.terraced) return this.isDry(x,z) || this.channels.contains(side,depth,.08);
    this.sampleBanks(depth);
    const bank = sign < 0 ? this.leftBank : this.rightBank;
    return (this.channels.outerBank(depth, sign, bank) - side) * sign >= 0.1;
  }

  floodedAt(x: number, z: number) {
    if (!this.tide) return false;
    const depth = x * gateAxis.x + z * gateAxis.z - this.radius;
    if (depth <= (this.spec.terraced?.dryApron ?? 2.6)) return false;
    if (this.channels && this.spec.terraced && this.roadTide===0 && !this.isDry(x,z)) {
      const side=x*gateAxis.z-z*gateAxis.x;
      return this.waterY>this.floodplainHeight(side) || this.channels.contains(side,depth);
    }
    this.sampleBanks(depth, true);
    const side = x * gateAxis.z - z * gateAxis.x;
    return (
      side < this.leftBank ||
      side > this.rightBank ||
      depth >= this.exposedEnd
    );
  }

  /** Shoulder separation in the wheel queue can push a walker sideways across the bank. */
  keepOnQuay(p: { x: number; z: number }, inset: number) {
    const depth = p.x * gateAxis.x + p.z * gateAxis.z - this.radius;
    const maxDepth = this.exposedEnd - inset;
    this.sampleBanks(Math.min(depth,maxDepth), true);
    const left = this.leftBank,
      right = this.rightBank;
    const margin = Math.min(inset, (right - left) / 2);
    const side = p.x * gateAxis.z - p.z * gateAxis.x;
    const shift = Math.max(left + margin, Math.min(side, right - margin)) - side;
    const end = Math.min(0,maxDepth-depth);
    if (!shift && !end) return false;
    p.x += gateAxis.z * shift + gateAxis.x * end;
    p.z += -gateAxis.x * shift + gateAxis.z * end;
    return true;
  }

  canWait(x: number, z: number) {
    return x * gateAxis.x + z * gateAxis.z >= this.radius && this.isDry(x, z, 0.32);
  }

  hitsProp(x: number, z: number) {
    const depth = x * gateAxis.x + z * gateAxis.z - this.radius;
    const side = x * gateAxis.z - z * gateAxis.x;
    return this.spec.props.some((prop) => {
      const clearance = prop.kind === 'roof' ? 1.65 : prop.kind === 'beacon' ? 1.05 : 0.6;
      return (depth - prop.depth) ** 2 + (side - prop.side) ** 2 < clearance ** 2;
    });
  }

  /** Reserve only the shallows beside the playable bank, with a dry route back on foot. */
  wadingEntry(x: number, z: number, landingOffset = 0) {
    const targetDepth = x * gateAxis.x + z * gateAxis.z - this.radius;
    const depth = targetDepth + landingOffset;
    const rows = this.spec.shore;
    if (depth < 1 || depth > rows[rows.length - 1].depth) return;
    const side = x * gateAxis.z - z * gateAxis.x;
    const edge = side < 0 ? 'left' : 'right',
      sign = side < 0 ? -1 : 1;
    const i = rows.findIndex((row) => row.depth >= depth);
    const a = rows[Math.max(0, i - 1)],
      b = rows[i];
    const t = i === 0 ? 0 : (depth - a.depth) / (b.depth - a.depth);
    const bank = this.bank(a, edge) * (1 - t) + this.bank(b, edge) * t;
    const offshore = (side - bank) * sign;
    if (offshore < 0.6 || offshore > 8.5) return;
    if (this.channels && (this.spec.terraced
      ? !this.channels.contains(side,targetDepth,.25)
      : side * sign + .35 > this.channels.outerBank(depth, sign, bank) * sign)) return;
    const entry = bank - sign * 0.7;
    for (const prop of this.spec.props) {
      const closest = Math.max(Math.min(entry, side), Math.min(Math.max(entry, side), prop.side));
      const clearance = prop.kind === 'roof' ? 1.65 : prop.kind === 'beacon' ? 1.05 : 0.6;
      if ((prop.depth - depth) ** 2 + (prop.side - closest) ** 2 < clearance ** 2) return;
    }
    return this.point(entry, depth);
  }

  // Each strip between two cross sections is convex. Connecting dry points at its boundaries
  // keeps even a long walk to an overflow row on pavement through every bend in the quay.
  path(from: { x: number; z: number }, to: { x: number; z: number; shore?: { x: number; z: number } }) {
    const depth = (p: typeof from) => p.x * gateAxis.x + p.z * gateAxis.z - this.radius;
    const side = (p: typeof from) => p.x * gateAxis.z - p.z * gateAxis.x;
    const a = depth(from),
      b = depth(to.shore ?? to);
    const rows = this.spec.shore.filter((row) => row.depth > Math.min(a, b) && row.depth < Math.max(a, b));
    if (a > b) rows.reverse();
    const points = [{ x: from.x, z: from.z }];
    for (const row of rows) {
      const t = (row.depth - a) / (b - a);
      const inset = Math.min(0.34, (row.right - row.left) / 3);
      const x = Math.max(
        this.bank(row, 'left') + inset,
        Math.min(this.bank(row, 'right') - inset, side(from) * (1 - t) + side(to.shore ?? to) * t)
      );
      points.push(this.point(x, row.depth));
    }
    if (to.shore) points.push(to.shore);
    points.push(to);
    return new QuayWalk(points, to.shore ? wadingHeight : 0);
  }
}

class QuayWalk {
  readonly length: number;
  private readonly ends: number[] = [0];
  constructor(private points: { x: number; z: number }[], private endY: number) {
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
      this.ends.push(length);
    }
    this.length = length;
  }
  at(t: number, out: { x: number; y: number; z: number }) {
    const distance = t * this.length;
    let i = 1;
    while (i < this.ends.length - 1 && this.ends[i] < distance) i++;
    const k = (distance - this.ends[i - 1]) / Math.max(0.000001, this.ends[i] - this.ends[i - 1]);
    const a = this.points[i - 1],
      b = this.points[i];
    out.y = i === this.ends.length - 1 ? this.endY * k : 0;
    out.x = a.x + (b.x - a.x) * k;
    out.z = a.z + (b.z - a.z) * k;
  }
}
