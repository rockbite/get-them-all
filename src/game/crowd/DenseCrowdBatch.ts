import type { HarborGround } from '../layouts/HarborGround';
import { stages, type Passenger } from './StationPassenger';
import { SwimBatch } from './SwimBatch';
import { Color, Vector3, type Group, DynamicDrawUsage, InstancedBufferAttribute, TSL } from 'three/webgpu';
import type { SceneSettings } from '../settings';
import { wakeSeconds } from './StationSleepers';
import { vipWalkerScale } from './vipAppearance';
import { contactTone, releaseTone, divertedTone, passengerPalette, type DiversionEffects } from './CrowdDiversion';
import { sampleWalk } from './bakedWalk';
import { CrowdBatch } from './CrowdBatch';
import type { CrowdVisibility } from './CrowdVisibility';
import type { DensePassengers } from './DensePassengers';
import type { WalkAtlas } from './WalkAtlas';

const stream = (size: number) => new InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(DynamicDrawUsage);

function submerged(p: Passenger, ground: HarborGround) {
  if (p.y > .23*ground.tide) return false;
  const spot = p.restSpot;
  if (spot && p.stage === stages.resting) {
    if (spot.sampledTide !== ground.tide || spot.sampledRadius !== ground.radius) {
      spot.sampledTide = ground.tide;
      spot.sampledRadius = ground.radius;
      spot.flooded = ground.floodedAt(p.x,p.z);
    }
    return spot.flooded;
  }
  return (p.stage !== stages.emerge || p.walkingToRest || p.wadingAshore || p.swim) && ground.floodedAt(p.x,p.z);
}

/** A single atlas/mesh draw for all packed station lanes, with one instance per camera-visible passenger. */
export class DenseCrowdBatch {
  readonly batch: CrowdBatch;
  readonly street: CrowdBatch;
  swimmers?: SwimBatch;
  private sceneSettings?: SceneSettings;
  setHarbor(open: boolean, parent: Group) {
    if (open === !!this.swimmers) return;
    if (open) {
      this.source = undefined;
      const swimmers = this.swimmers = new SwimBatch();
      if (this.sceneSettings) swimmers.apply(this.sceneSettings);
      parent.add(swimmers.mesh);
      swimmers.load();
    } else {
      this.swimmers!.mesh.removeFromParent();
      this.swimmers!.dispose();
      this.swimmers=undefined;
      this.streetOwners.length = 0;
    }
  }
  private readonly restingTint = TSL.uniform(new Vector3(1, 1, 1));
  private readonly diversionTint = TSL.uniform(new Color());
  private readonly contactTint = TSL.uniform(new Color());
  private readonly releaseTint = TSL.uniform(new Color());
  private paintedEffects?: DiversionEffects;
  private readonly ordinaryTint = TSL.uniform(new Color());
  private readonly recovery = TSL.uniform(0);
  private paintedDiversion?: number;
  private readonly blend = TSL.uniform(0);
  private readonly clock = TSL.uniform(0);
  private paths = stream(256);
  private facing = stream(256);
  private stride = stream(256);
  private source?: DensePassengers;
  private drawnTide = 0;
  private readonly streetOwners: Passenger[] = [];
  private readonly wetRows: number[] = [];
  private positions = stream(256);
  private motion = stream(256);
  private readonly range = { start: 0, count: 0 };

  constructor(atlas: WalkAtlas) {
    const place = TSL.attribute('personPlacement', 'vec4');
    const gait = TSL.attribute('personGait', 'vec4');
    // Four-unit bands leave room for both positive scale and negative wake tint in [-1, 1].
    const palette = gait.w.add(1.5).div(4).floor();
    const role = palette.mod(2);
    const appearance = gait.w.sub(palette.mul(4));
    // Only ordinary walkers need the charcoal-to-gray tint when they rest.
    const restingColor = (kind: typeof role) => kind.greaterThan(0).select(TSL.vec3(1), this.restingTint);
    const tint = (band: typeof palette, kind: typeof role, ordinary: ReturnType<typeof restingColor>) => {
      // Diversion and release use the white atlas panel. Restore each rider's actual pigment as the glow fades.
      const normal = kind.greaterThan(0).select(TSL.vec3(1), this.ordinaryTint.rgb).mul(ordinary);
      const release = TSL.mix(normal, this.releaseTint.rgb, this.recovery);
      const diverted = band.greaterThanEqual(contactTone).select(this.contactTint.rgb, this.diversionTint.rgb);
      return TSL.varying(band.greaterThanEqual(releaseTone).select(release, band.greaterThanEqual(divertedTone).select(diverted, ordinary)));
    };
    const clay = TSL.mix(TSL.vec3(1), restingColor(role), TSL.smoothstep(0, 1, appearance.negate()));
    this.batch = new CrowdBatch(atlas, 'game', TSL.vec4(place.xy, place.z.sin(), place.z.cos()), gait.xyz,
      false, appearance.lessThan(0).select(1, appearance),
      tint(palette, role, clay), place.w, place.w, role, undefined, palette.min(1));
    this.batch.bindStreams(this.positions, this.motion);
    const step = TSL.attribute('streetStride', 'vec4');
    const xy = TSL.mix(place.xy, place.zw, this.blend);
    const yaw = gait.x.add(this.blend.mul(gait.y));
    const phase = gait.z.add(this.blend.mul(gait.w));
    const weight = TSL.mix(step.x, step.y, this.blend);
    const pose = TSL.vec3(phase.sin().mul(weight), phase.cos().abs().mul(.04).mul(weight), weight);
    const scale = TSL.smoothstep(0, .6, this.clock.sub(step.z)).mul(step.w.greaterThanEqual(0).and(step.w.notEqual(1)).select(1, 0));
    const wakeLeft = step.z.negate().sub(1).sub(this.clock);
    const streetPalette = step.w.div(2).floor();
    const streetRole = streetPalette.mod(2);
    const streetTint = tint(streetPalette, streetRole, TSL.mix(TSL.vec3(1), restingColor(streetRole), TSL.smoothstep(0, wakeSeconds, wakeLeft)));
    this.street = new CrowdBatch(atlas, 'game', TSL.vec4(xy, yaw.sin(), yaw.cos()), pose, false, scale, streetTint,
      step.w.fract().negate(), undefined, streetRole, undefined, streetPalette.min(1));
    this.bindStreet();
  }

  private bindStreet() {
    this.street.bindStreams(this.paths, this.facing);
    this.street.bindAttribute('streetStride', this.stride);
  }

  private drawStreet(lanes: DensePassengers, visibility: CrowdVisibility, x: number, z: number,
    alpha: number, points: boolean) {
    const packed = lanes.packed;
    if (!packed) { this.street.count = 0; return 0; }
    const harbor = lanes.harbor;
    const tide = !points && this.swimmers?.ready ? harbor?.tide ?? 0 : 0;
    const tideChanged = this.drawnTide !== tide;
    let refresh = this.source !== lanes;
    this.drawnTide = tide;
    this.source = lanes;
    if (lanes.people.length + packed.pendingDrawSlots > this.paths.count) {
      const size = 2 ** Math.ceil(Math.log2(lanes.people.length + packed.pendingDrawSlots));
      this.paths.dispose(); this.facing.dispose(); this.stride.dispose();
      this.paths = stream(size); this.facing = stream(size); this.stride = stream(size);
      this.bindStreet();
      refresh = true;
    }
    const result = packed.draw(visibility, x, z, alpha, lanes.renderTime, this.paths.array as Float32Array,
      this.facing.array as Float32Array, this.stride.array as Float32Array, lanes.visibleByStation, refresh, this.swimmers ? this.streetOwners : undefined);
    // Reclassify the published render rows when the water changes. The path planner keeps its own cadence.
    const first = tideChanged ? 0 : result.start;
    if (!first) this.wetRows.length = 0;
    if (harbor && (tide || tideChanged || harbor.spec.terraced)) {
      const swimY = -.42+harbor.waterY;
      // Classify only rows the packed solver republishes. Preserve its culling and interpolation.
      for (let i = first; i < result.count; i++) {
        const stored=this.stride.getW(i);
        const palette=Math.floor(stored<0 ? -1-stored : stored);
        if (palette === 1) continue;
        const x = this.paths.getX(i), z = this.paths.getY(i);
        if (tide && harbor.floodedAt(x,z)) {
          this.stride.setW(i,-1-palette);
          this.wetRows.push(i);
        } else if (harbor.spec.terraced) {
          // The integer is the appearance. Its fraction holds the dry street's shallow drop.
          this.stride.setW(i,palette-harbor.streetHeight(x,z));
        } else this.stride.setW(i,palette);
      }
      for (const row of this.wetRows) {
        const encoded = this.stride.getW(row);
        if (encoded >= 0) continue; // The solver retired this instance between plans.
        const x = this.paths.getX(row), z = this.paths.getY(row), t = result.blend;
        const born = this.stride.getZ(row), scale = Math.min(1, Math.max(0,(lanes.renderTime-born)/.6));
        const dx=this.paths.getZ(row)-x, dz=this.paths.getW(row)-z;
        if (scale > 0) {
          const yaw = this.facing.getX(row) + this.facing.getY(row) * t;
          const vip = ((-1 - encoded) / 2) % 2 !== 0;
          this.swimmers?.surface(x + dx*t, z + dz*t, yaw, swimY, false, vip, scale,
            this.streetOwners[row].serial, dx*dx + dz*dz > .0001);
        }
      }
    }
    if (tideChanged && result.count) {
      result.dirtyStart = 0;
      result.dirtyEnd = result.count;
    }
    this.clock.value = lanes.renderTime;
    this.blend.value = result.blend;
    if (result.start < result.count) {
      for (const attr of [this.paths, this.facing]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(result.start * 4, (result.count - result.start) * 4);
        attr.needsUpdate = true;
      }
    }
    if (result.dirtyEnd > result.dirtyStart || result.appearanceRows.length) {
      this.stride.clearUpdateRanges();
      if (result.dirtyEnd > result.dirtyStart)
        this.stride.addUpdateRange(result.dirtyStart*4, (result.dirtyEnd-result.dirtyStart)*4);
      for (const row of result.appearanceRows) this.stride.addUpdateRange(row*4 + 3, 1);
      this.stride.needsUpdate = true;
    }
    this.street.count = result.count;
    return result.visible;
  }

  apply(settings: SceneSettings) {
    this.sceneSettings=settings;
    this.swimmers?.apply(settings);
    this.batch.apply(settings);
    this.street.apply(settings);
    const active = this.ordinaryTint.value.set(settings.humanColor), sleeping = new Color(settings.sleepingHumanColor);
    this.restingTint.value.set(sleeping.r / Math.max(.001, active.r), sleeping.g / Math.max(.001, active.g),
      sleeping.b / Math.max(.001, active.b));
  }

  draw(lanes: DensePassengers | undefined, visibility: CrowdVisibility, offsetX: number, offsetZ: number, alpha: number, points = false) {
    lanes?.prepareView(alpha);
    this.swimmers?.begin(lanes?.renderTime ?? 0);
    if (!lanes || (!lanes.people.length && !lanes.sinking.length)) {
      if (lanes) { lanes.drawn = 0; lanes.visibleByStation.fill(0); }
      this.batch.count = this.street.count = 0;
      return;
    }
    const streams = lanes.packed ? lanes.emerging : lanes.allStreams;
    const color = lanes.divertedColor, effects = lanes.diversionEffects;
    if (color !== undefined && (this.paintedDiversion !== color || this.paintedEffects !== effects)) {
      this.diversionTint.value.setHex(color);
      if (effects) {
        this.contactTint.value.setHex(effects.contactColor).lerp(this.diversionTint.value, 1 - effects.contactMix);
        this.releaseTint.value.setHex(effects.releaseColor);
      }
      this.paintedDiversion = color;
      this.paintedEffects = effects;
    }
    const required = lanes.packed ? streams.reduce((sum, stream) => sum + stream.length, 0) : lanes.people.length;
    if (required > this.positions.count) {
      const capacity = 2 ** Math.ceil(Math.log2(required));
      this.positions.dispose(); this.motion.dispose();
      this.positions = stream(capacity); this.motion = stream(capacity);
      this.batch.bindStreams(this.positions, this.motion);
    }
    lanes.visibleByStation.fill(0);
    this.recovery.value = lanes.releaseFlashStrength;
    const streetVisible = this.drawStreet(lanes, visibility, offsetX, offsetZ, alpha, points);
    const swimmingStreet = (this.swimmers?.visibleCount ?? 0);
    const now = lanes.renderTime;
    const harbor = lanes.harbor, tide = harbor?.tide ?? 0;
    const waterY = harbor?.waterY ?? 0;
    for (const p of lanes.sinking) {
      const scale = Math.max(0,Math.min(1,(p.until-now)/.45));
      if (scale && visibility.containsFigure(offsetX+p.x,offsetZ+p.z,0,scale))
        this.swimmers?.surface(p.x,p.z,p.yaw,-.42+waterY,p.resting,p.vip,scale,p.serial,p.moving);
    }
    let visible = 0;
    for (const stream of streams) for (const p of stream) {
      lanes.place(p);
      const x = p.x, z = p.z, y = p.y;
      const renderScale = p.fare?.role ? p.scale * vipWalkerScale : p.scale;
      if (p.scale <= .001 || !visibility.containsFigure(offsetX + x, offsetZ + z, y, renderScale)) continue;
      const flooded = harbor && tide > 0 && submerged(p,harbor);
      if (!points && this.swimmers?.ready && (flooded || (y < -.22 && (p.swim || p.wadingAshore || p.restSpot?.shore)))) {
        this.swimmers.add(p,this.diversionTint.value,this.contactTint.value,this.releaseTint.value,this.recovery.value,flooded ? -.42+waterY : y+waterY);
        lanes.visibleByStation[p.station]++;
        continue;
      }
      let feet = y;
      if (harbor?.spec.terraced && y <= .01) {
        const spot = p.stage === stages.resting ? p.restSpot : undefined;
        if (spot && spot.heightRadius !== harbor.radius) {
          spot.heightRadius = harbor.radius;
          spot.streetHeight = harbor.streetHeight(x,z);
        }
        feet += spot?.streetHeight ?? harbor.streetHeight(x,z);
      }
      this.positions.setXYZW(visible, x, z, p.yaw, feet);
      sampleWalk(this.motion, visible, p.phase, p.gaitSpeed);
      // Negative values carry sleeping tint weight; these passengers already have full scale.
      const appearance = p.restSpot ? -1 : p.wakeUntil > now ? (now - p.wakeUntil) / wakeSeconds : p.scale;
      this.motion.setW(visible++, 4 * passengerPalette(p) + appearance);
      lanes.visibleByStation[p.station]++;
    }
    lanes.drawn = visible + streetVisible + (this.swimmers?.visibleCount ?? 0) - swimmingStreet;
    this.batch.count = visible;
    if (!visible) return;
    this.range.count = visible * 4;
    this.positions.updateRanges[0] = this.motion.updateRanges[0] = this.range;
    this.positions.needsUpdate = this.motion.needsUpdate = true;
  }
}
