import { Box3, Vector3, type Raycaster } from 'three/webgpu';
import type { EventClassContext } from '../EventClass';
import { Display } from './Display';
import { Eruption } from './Eruption';
import { coneShift } from './Location';
import { Petrified, visibleLimit, type Pose } from './Petrified';
import { sites, standingRoom } from './TrapSites';

// One exact 48-bit integer per visible pose in the numeric package save.
// Two 16-bit coordinates at 1/256 unit resolution and two 8-bit angles.
const angleUnit = (2 * Math.PI) / 256;
function encode(p: Pose) {
  const x = Math.round(p.x * 256) + 32768,
    z = Math.round(p.z * 256) + 32768;
  const yaw = Math.round(p.yaw / angleUnit) & 255;
  const phase = Math.round(p.phase / angleUnit) & 255;
  return (x * 65536 + z) * 65536 + yaw * 256 + phase;
}

function decode(code: number): Pose {
  return {
    x: (Math.floor(code / 2 ** 32) - 32768) / 256,
    z: ((code >>> 16) - 32768) / 256,
    yaw: ((code >> 8) & 255) * angleUnit,
    phase: (code & 255) * angleUnit,
  };
}

const savedPose = (i: number, j: number) => 'ice' + i + '_' + j;

export class Trap {
  readonly road;
  readonly bounds = new Box3();
  private readonly state;
  private readonly eruption;
  private readonly crowd;
  private readonly groups = sites.map((): Pose[] => []);
  private readonly returning: { pose: Pose; start: number }[] = [];
  private readonly display;
  private readonly center = new Vector3();
  private readonly badgeOffset = new Vector3();
  private visible = 0;
  private drawn = -1;

  constructor(ctx: EventClassContext) {
    const { scene, gameplay } = ctx;
    this.road = standingRoom(ctx);
    this.state = gameplay.state;
    const { x, z } = scene.approachAxis;
    this.badgeOffset.set(2.32 * x + coneShift * z, 0, 2.32 * z - coneShift * x);
    this.eruption = new Eruption(scene);
    this.crowd = new Petrified(scene);
    this.display = new Display(scene);
  }

  hit(ray: Raycaster) {
    for (const group of this.groups)
      for (const p of group) {
        this.center.set(p.x, 0.68, p.z);
        if (ray.ray.distanceSqToPoint(this.center) < 0.54 ** 2) return true;
      }
    return false;
  }

  // Ordinary traffic can cross a previous impact again. Keep the first
  // person still and give a subsequent one the nearest empty shoulder space.
  private occupied(x: number, z: number) {
    for (const group of this.groups)
      for (const p of group) {
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < 0.45 ** 2) return true;
      }
    return false;
  }

  private keep(index: number, pose: Pose) {
    this.road.reserve(pose.x, pose.z);
    this.bounds.expandByPoint(this.center.set(pose.x, 0, pose.z));
    this.groups[index].push(pose);
    this.visible++;
  }

  freeze(index: number, x: number, z: number) {
    if (this.visible >= visibleLimit) return;
    const pose = this.crowd.snapshot(x, z, this.visible);
    const group = this.groups[index];
    const s = this.state;
    if (this.occupied(x, z)) {
      const point = this.road.nearby(x, z);
      if (point) {
        pose.x = point.x;
        pose.z = point.z;
      }
    }
    s[savedPose(index, group.length)] = encode(pose);
    this.keep(index, pose);
  }

  private restore() {
    const s = this.state;
    for (const [i, site] of sites.entries()) {
      for (let j = 0; j < s[site.total] && this.visible < visibleLimit; j++) {
        const code = s[savedPose(i, j)];
        if (code === undefined) break;
        this.keep(i, decode(code));
      }
    }
    if (this.visible) return;
    // Prior versions saved only a center and station counts for each impact.
    for (const [i, site] of sites.entries()) {
      while (this.groups[i].length < s[site.total] && this.visible < visibleLimit) this.freeze(i, s[site.x], s[site.z]);
    }
  }

  next(index: number) {
    const group = this.groups[index];
    if (this.state[sites[index].total] > group.length && group.length) {
      return group[this.state.returned % group.length];
    }
    return group[group.length - 1];
  }

  thaw(index: number) {
    const group = this.groups[index];
    if (group.length <= this.state[sites[index].total]) return;
    this.returning.push({ pose: group.pop()!, start: this.state.time });
    this.visible--;
    delete this.state[savedPose(index, group.length)];
  }

  update(crater: Vector3, origin: Vector3) {
    const s = this.state;
    this.eruption.update(s, crater);
    if (!s.captured && s.rescue < 0 && !this.bounds.isEmpty()) {
      this.road.clear();
      this.bounds.makeEmpty();
    }
    if (this.drawn !== s.captured || this.returning.length) {
      if (this.drawn <= 0 && !this.visible && s.captured) this.restore();
      let row = 0;
      for (const group of this.groups) for (const p of group) this.crowd.write(row++, p);
      // Cover the host's short arrival scale-up with the same full-sized
      // walker, matching its new stride until the live draw takes over.
      while (this.returning.length && s.time - this.returning[0].start >= 0.58) this.returning.shift();
      if (this.returning.length) this.crowd.prepareReturns();
      for (const { pose, start } of this.returning) this.crowd.write(row++, pose, s.time - start);
      this.crowd.show(row);
      this.drawn = s.captured;
    }
    this.center.copy(origin).add(this.badgeOffset);
    this.display.update(this.center, 0.55, s.captured, s.time, s.rescue >= 0);
  }
}
