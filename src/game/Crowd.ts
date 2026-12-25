import { halfOpening } from './gate/GateOpenings';
import {
  Box3, Quaternion, Vector3, SRGBColorSpace, DynamicDrawUsage, TSL, Group, InstancedBufferAttribute, type OrthographicCamera, type Object3D,
  type WebGPURenderer,
} from 'three/webgpu';
import { limits, type SceneSettings } from './settings';
import { sampleWalk, WALK_CYCLE } from './crowd/bakedWalk';
import { subway, subwayWalkRisePerTread } from './stations/StationLayout';
import type { PlazaQueue } from './stations/PlazaQueue';
import { DenseCrowdBatch } from './crowd/DenseCrowdBatch';
import { DoorTraffic } from './crowd/DoorTraffic';
import type { Gate } from './Gate';
import { CrowdVisibility } from './crowd/CrowdVisibility';
import { CrowdBatch, type CrowdTier } from './crowd/CrowdBatch';
import { WaitingField, type FieldShape } from './crowd/WaitingField';
import { fieldShader } from './crowd/fieldShader';
import { GuestCostumes } from './arrivals/GuestCostumes';
import { goldWalkerTint, guestTint } from './arrivals/guestTint';
import { Visitor } from '#rules/arrivals/Visitors';
import type { Entrance } from '#rules/arrivals/ArrivalService';
import { dockDistance, dockLane, terminalScale } from './arrivals/TerminalLayout';
import { VIP_PALETTE_STRIDE } from './crowd/vipAppearance';
import { CrowdMeshBudget } from './crowd/CrowdMeshBudget';
import { WalkAtlas } from './crowd/WalkAtlas';
import { ENTRY_ANGLE } from './gate/GateContact';
import { attachCrowdVoiceEvents } from '../audio/CrowdVoiceEvents';

/** The most people simulated on their way to the door, at the largest door. */
const MAX_DOOR_CROWD = 700;
/** Simulated people approaching the door. A bigger door swallows more, so it needs more to stay packed. */
export const doorCrowd = (radius: number) => Math.min(MAX_DOOR_CROWD, Math.round(160 + 40 * radius));
/** Places beyond the ordinary crowd that guest parties may still use. */
const GUEST_SLOTS = 40;
/** Admitted people keep walking into the lobby; they get their own share of the simulation. */
const CORE_PEOPLE = Math.ceil((MAX_DOOR_CROWD + GUEST_SLOTS) * 2.5);
/** Station streams can fill the next compartment while earlier passengers are still exiting. */
const STATION_TRAFFIC_FACTOR = 2.5;
const MAX_STATION_TRAFFIC = Math.ceil(CORE_PEOPLE * STATION_TRAFFIC_FACTOR);
/** People per square metre in the funnel the simulated crowd fills in front of the mouth. */
const FUNNEL_DENSITY = 2;
const FUNNEL_SLOPE = .55;
const GATE_AREA = 30;
const mod = (n: number, period: number) => n - period * Math.floor(n / period);

function passengerPalette(kind: Visitor, role: number, goldenExit: boolean) {
  return role * VIP_PALETTE_STRIDE + (goldenExit ? goldWalkerTint : role ? 0 : kind);
}

class InstanceStream extends InstancedBufferAttribute {
  private readonly occupied = { start: 0, count: 0 };
  constructor(size: number, capacity = CORE_PEOPLE) {
    super(new Float32Array(capacity * size), size);
    this.setUsage(DynamicDrawUsage);
  }
  override setXYZW(index: number, x: number, y: number, z: number, w: number) {
    const data = this.array, at = index * this.itemSize;
    data[at] = x; data[at+1] = y; data[at+2] = z; data[at+3] = w;
    return this;
  }
  override setXYZ(index: number, x: number, y: number, z: number) {
    const data = this.array, at = index * this.itemSize;
    data[at] = x; data[at+1] = y; data[at+2] = z;
    return this;
  }
  publish(count: number) {
    this.occupied.count = count * this.itemSize;
    this.updateRanges[0] = this.occupied;
    this.needsUpdate = true;
  }
}

export class Crowd {
  static renderMode: 'on' | 'off' | 'prep' = 'on';
  static get renderingEnabled() { return Crowd.renderMode !== 'off'; }
  static set renderingEnabled(enabled: boolean) { Crowd.renderMode = enabled ? 'on' : 'off'; }
  static detailOverride: 'auto' | 'walker' | 'sprite' = 'auto';
  private readonly meshBudget = new CrowdMeshBudget();
  readonly root = new Group();
  private renderParent: Group['parent'] = null;
  private pendingAppearance?: SceneSettings;
  private readonly center: CrowdBatch;
  private readonly dense?: DenseCrowdBatch;
  private readonly gateBounds = new Box3();
  private paintedJob = 0;
  private paintedView = -1;
  private paintedGoldenDoor = false;
  private paintedDiversionRevision = 0;
  private paintedPrepOnly = false;
  private readonly atlas: WalkAtlas;
  private readonly ownsAtlas: boolean;
  get walkAtlas() { return this.atlas; }
  private placements = new InstanceStream(4);
  private gaits = new InstanceStream(4);
  readonly traffic = new DoorTraffic();
  passengerSeats: readonly Object3D[] = [];
  private readonly flying: CrowdBatch;
  private flyPlace = new InstanceStream(4, MAX_STATION_TRAFFIC);
  private flyGait = new InstanceStream(3, MAX_STATION_TRAFFIC);
  private tilts = new InstanceStream(4, MAX_STATION_TRAFFIC);
  private readonly plazaPoint = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly visibility = new CrowdVisibility();
  private voiceCamera?: OrthographicCamera;
  private cameraBufferHeight = 0;
  private frustumDirty = false;
  private readonly voicePoint = new Vector3();
  private readonly stopVoiceEvents?: () => void;
  private readonly waiting?: { field: WaitingField; shader: ReturnType<typeof fieldShader>; batch: CrowdBatch; visible: number };
  private wallAngle = 0;
  private wallOffset = 0;
  /** Half the angular width of the approach mouth, as in Gate.entryHalfGap. */
  private entryHalfGap = .42;
  private layoutDirty = true;
  private viewDirty = true;
  private worldX = NaN;
  private worldZ = NaN;
  private count = 5;
  private inspection = false;
  private inspectionX = 0;
  private clock = 0;
  private inspectionPhase = 0;
  private zoomTier: CrowdTier = 'walker';
  private tier: CrowdTier = 'walker';
  private pixelsPerHeight = 100;
  private height = 1;
  private headRadius = .225;
  private costumes?: GuestCostumes;
  private contact = 1;
  extent = GATE_AREA;
  private spawnDistance = 0;

  constructor(private readonly mode: 'play' | 'lab' | 'reference' = 'play', shared?: WalkAtlas) {
    const detail = mode === 'reference' ? 'reference' : 'game';
    this.atlas = shared ?? new WalkAtlas(() => mode !== 'play' || Crowd.renderingEnabled);
    this.ownsAtlas = !shared;
    const motion = TSL.attribute('personGait', 'vec4');
    // The gait's fourth value carries the walker's palette index and its appear scale.
    const tint = motion.w.div(2).floor();
    // Ground walkers pack x, z, yaw and foot elevation into the existing placement stream.
    const ground = TSL.attribute('personPlacement', 'vec4');
    const facing = TSL.vec4(ground.xy, ground.z.sin(), ground.z.cos());
    // The contact stamp rests on the visible tread while the body rises along the incline.
    const treadY = ground.w.div(subwayWalkRisePerTread).floor().max(-subway.steps).mul(subway.rise);
    const shadowY = ground.w.lessThan(0).select(treadY, ground.w);
    const groundTint = guestTint(tint.mod(VIP_PALETTE_STRIDE));
    this.center = new CrowdBatch(this.atlas, detail, facing, motion.xyz, false,
      motion.w.sub(tint.mul(2)), groundTint.rgb, ground.w, shadowY, tint.div(VIP_PALETTE_STRIDE).floor(), groundTint.a);
    this.center.bindStreams(this.placements, this.gaits);
    const flyerPalette = ground.w;
    const flyerTint = guestTint(flyerPalette.mod(VIP_PALETTE_STRIDE));
    this.flying = new CrowdBatch(this.atlas, detail, undefined, undefined, true, undefined,
      flyerTint.rgb, undefined, undefined, flyerPalette.div(VIP_PALETTE_STRIDE).floor(), flyerTint.a);
    this.flying.bindStreams(this.flyPlace, this.flyGait, this.tilts);
    this.root.add(this.center.root, this.flying.root);
    if (mode === 'play') {
      this.dense = new DenseCrowdBatch(this.atlas);
      this.root.add(this.dense.batch.root, this.dense.street.root);
      this.stopVoiceEvents = attachCrowdVoiceEvents(this.traffic, point => {
        if (this.inspection || !this.voiceCamera || !Number.isFinite(this.worldX)) return;
        const x = this.worldX + point.x, z = this.worldZ + point.z;
        this.refreshFrustum();
        if (!this.visibility.contains(x, z)) return;
        return this.voicePoint.set(x, .65, z).project(this.voiceCamera).x * .5;
      });
    }
    if (mode === 'lab') {
      const field = new WaitingField();
      const shader = fieldShader(field);
      const batch = new CrowdBatch(this.atlas, detail, shader.placement, shader.gait, false, shader.scale);
      this.waiting = { field, shader, batch, visible: 0 };
      this.root.add(batch.root);
    }
  }

  private syncRendering() {
    if (this.mode !== 'play') return;
    this.root.visible = Crowd.renderingEnabled;
    if (!this.root.visible && this.root.parent) {
      // Three updates world matrices even for invisible children still in the scene.
      this.renderParent = this.root.parent;
      this.root.removeFromParent();
    } else if (this.root.visible && this.renderParent) {
      this.renderParent.add(this.root);
      this.renderParent = null;
    }
  }

  apply(s: SceneSettings) {
    const count = Math.min(limits.crowdCount[1], Math.max(1, Math.round(s.crowdCount)));
    const wallAngle = s.wallAngle * Math.PI / 180;
    const wallOffset = Math.max(-s.radius * .92, Math.min(s.radius * .92, s.wallOffset));
    this.layoutDirty ||= count !== this.count || wallAngle !== this.wallAngle || wallOffset !== this.wallOffset;
    this.count = count;
    this.wallAngle = wallAngle;
    this.wallOffset = wallOffset;
    this.entryHalfGap = halfOpening(s.opening * Math.PI / 180);
    this.traffic.setFacade(wallAngle, wallOffset);
    this.headRadius = .225 * s.headSize;
    this.height = .335 * s.legLength + .565 * s.bodyHeight + .45 * s.headSize - .104;
    if (this.ownsAtlas && !this.traffic.onAdmission) this.traffic.resize(Math.min(count, doorCrowd(s.radius)), s.radius);
    this.syncRendering();
    if (this.mode === 'play' && !this.root.visible) this.pendingAppearance = s;
    else this.applyAppearance(s);
    if (this.mode !== 'play' && this.layoutDirty) this.configure();
  }

  private applyAppearance(s: SceneSettings) {
    this.center.apply(s);
    this.flying.apply(s);
    this.dense?.apply(s);
    if (this.ownsAtlas) this.atlas.apply(s);
    this.waiting?.batch.apply(s);
    this.pendingAppearance = undefined;
  }

  /**
   * The waiting horde packs against the ring, except for a funnel in front of the mouth
   * that the simulated door crowd fills: half width at the mouth, and its length.
   */
  funnel(radius: number) {
    const mouth = radius * Math.sin(this.entryHalfGap) + .4;
    const area = doorCrowd(radius) / FUNNEL_DENSITY;
    const length = (-2 * mouth + Math.sqrt(4 * mouth * mouth + 4 * FUNNEL_SLOPE * area)) / (2 * FUNNEL_SLOPE);
    return { mouth, length, slope: FUNNEL_SLOPE };
  }

  /** Free simulated places for an entrance; guest parties may use the reserved slots. */
  room(entrance: Entrance | 'plaza') {
    const ordinary = doorCrowd(this.traffic.radius);
    const approach = entrance === 'plaza' ? Math.round(ordinary * STATION_TRAFFIC_FACTOR)
      : ordinary + (entrance === 'guest' ? GUEST_SLOTS : 0);
    const total = entrance === 'plaza' ? MAX_STATION_TRAFFIC : CORE_PEOPLE;
    return Math.max(0, Math.min(approach - this.traffic.approaching, total - this.traffic.people.length));
  }

  arrive(count: number, radius: number, kind: Visitor, weight: number, entrance: Entrance) {
    // Reserve space for parties even when road traffic backs up behind a stationary gate.
    this.traffic.movement?.flush();
    const current = this.traffic.people.length;
    const accepted = Math.max(0, Math.min(this.room(entrance), count));
    if (!accepted) return 0;
    if (entrance === 'road') {
      this.traffic.resize(current + accepted, radius, Math.max(radius + 2.5, this.spawnDistance), kind, weight, 0, 1.2, true);
      return accepted;
    }
    const platform = entrance === 'platform';
    const distance = platform ? dockDistance(radius) - terminalScale(radius) * 1.45 : radius + 1.2;
    // Passengers step off along the whole platform, as a group rather than in single file.
    this.traffic.resize(current + accepted, radius, distance, kind, weight, platform ? dockLane(radius) : 0,
      platform ? 3.6 * terminalScale(radius) : .45);
    return accepted;
  }

  private fieldShape(radius: number): FieldShape {
    // Round the inner row to a half step so a growing door re-lays the field only occasionally.
    const inner = Math.ceil((radius + .75) * 2) / 2;
    const funnel = this.funnel(inner - .75);
    const clearing = this.waiting?.shader.funnel.value;
    clearing?.set(inner - .75, funnel.mouth, funnel.slope, funnel.length);
    return { inner, wallAngle: this.wallAngle, wallOffset: this.wallOffset };
  }

  /** Clear the terminal berth in field space (relative to the gate centre). */
  setTerminal(open: boolean, radius: number) {
    const terminal = this.waiting?.shader.terminal.value;
    if (!terminal) return;
    const fx = Math.cos(ENTRY_ANGLE), fz = Math.sin(ENTRY_ANGLE);
    const scale = terminalScale(radius), distance = dockDistance(radius), lane = dockLane(radius);
    terminal.set(fx * distance + fz * lane, fz * distance - fx * lane, scale, open ? 1 : 0);
    // Terminal local x runs across the approach, local z along it.
    this.waiting!.shader.terminalAxis.value.set(fz, -fx, fx, fz);
  }

  private configure() {
    this.extent = GATE_AREA;
    const extra = Math.max(0, this.count - doorCrowd(this.traffic.radius));
    if (this.waiting) {
      this.waiting.field.configure(extra, this.fieldShape(this.traffic.radius));
      this.extent = Math.max(this.extent, this.waiting.field.extent);
    }
    this.layoutDirty = false;
    this.viewDirty = true;
  }

  overviewZoom(width: number, height: number, yaw: number, elevation: number) {
    // Include the ends of the physical queue, especially after rotating a
    // landscape or portrait view with a partially populated first GPU page.
    const core = this.traffic.bounds;
    const coreReach = core.isEmpty() ? 0 : Math.hypot(Math.max(-core.min.x, core.max.x),
      Math.max(-core.min.z, core.max.z)) + Math.max(3, core.max.y);
    let halfWidth = Math.max(GATE_AREA, coreReach), halfHeight = halfWidth;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const box = this.waiting?.field.localBounds;
    if (box) {
      for (const x of [box.min.x, box.max.x]) for (const z of [box.min.z, box.max.z]) {
        halfWidth = Math.max(halfWidth, Math.abs(x * cos - z * sin) + 3);
        halfHeight = Math.max(halfHeight, Math.abs(x * sin + z * cos) * Math.sin(elevation) + 3);
      }
    }
    return .94 * Math.min(width / (2 * halfWidth), height / (2 * halfHeight));
  }

  setInspection(enabled: boolean, x = 0) {
    if (enabled && !this.inspection) this.inspectionPhase = 0;
    this.inspection = enabled;
    this.inspectionX = x;
    this.viewDirty = true;
  }

  setCamera(camera: OrthographicCamera, bufferHeight: number) {
    this.voiceCamera = camera;
    this.cameraBufferHeight = bufferHeight;
    this.frustumDirty = true;
    if (this.mode === 'play' && !Crowd.renderingEnabled) camera.updateMatrixWorld();
    else this.refreshFrustum();
    // GameRoot caps the spawn framing at 1.1x, even when inspecting a distant queue.
    const halfHeight = (camera.top - camera.bottom) / 2;
    if (!this.inspection) this.spawnDistance = halfHeight * Math.min(1.1, 1 / camera.zoom) / .74 + 1.5;
    this.viewDirty = true;
  }

  private refreshFrustum() {
    if (!this.frustumDirty || !this.voiceCamera) return;
    this.visibility.setCamera(this.voiceCamera);
    this.frustumDirty = false;
  }

  private select() {
    this.refreshFrustum();
    const camera = this.voiceCamera;
    if (camera) this.pixelsPerHeight = this.cameraBufferHeight * camera.zoom * Math.abs(camera.matrixWorld.elements[5]) /
      (camera.top - camera.bottom);
    const waiting = this.waiting;
    if (waiting) {
      waiting.visible = this.inspection ? 0 : waiting.field.select(this.visibility, this.worldX, this.worldZ);
      waiting.shader.allVisible.value = waiting.field.allVisible;
    }
    this.viewDirty = false;
  }

  tick(gate: Gate, dt: number, nearbyPlazaWalkers = 0) {
    this.entryHalfGap = gate.entryHalfGap;
    // Door admissions and recycling are independent of camera visibility.
    this.traffic.step(gate, dt, this.height * .5, this.spawnDistance, nearbyPlazaWalkers);
  }

  update(dt: number, gate: Gate, alpha: number, plaza?: PlazaQueue) {
    const { offsetX: centerX, offsetZ: centerZ } = gate;
    if (this.worldX !== centerX || this.worldZ !== centerZ) {
      this.worldX = centerX;
      this.worldZ = centerZ;
      this.viewDirty = true;
    }
    const lanes = this.inspection ? undefined : plaza?.dense;
    this.syncRendering();
    if (!this.root.visible) {
      this.paintedJob = 0;
      lanes?.skipDrawing(alpha);
      return;
    }
    this.dense?.setHarbor(!!plaza?.places[0]?.ground?.closedEnd, this.root);
    if (this.pendingAppearance) this.applyAppearance(this.pendingAppearance);
    if (this.viewDirty) this.select();

    const packed = !!lanes && (!!plaza?.usingDenseTraffic || lanes.people.length > 0);
    const pixels = this.height * this.pixelsPerHeight;
    const lastTier = this.tier;
    if (this.inspection || pixels >= (this.zoomTier === 'walker' ? 18 : 22)) this.zoomTier = 'walker';
    else if (!packed && pixels <= (this.zoomTier === 'point' ? 1.8 : 1.3)) this.zoomTier = 'point';
    else this.zoomTier = 'sprite';
    this.tier = this.mode === 'play' && Crowd.detailOverride !== 'auto' ? Crowd.detailOverride : this.zoomTier;
    this.contact = this.inspection ? 1 : Math.min(1, Math.max(0, (pixels - 18) / 8));
    this.root.position.set(this.inspection ? this.inspectionX : centerX, 0, this.inspection ? 0 : centerZ);
    this.clock = mod(this.clock + dt, 1000);
    if (this.waiting) {
      this.waiting.batch.count = this.waiting.visible;
      this.waiting.batch.show(this.tier, this.contact);
      this.waiting.shader.clock.value = this.clock;
      this.setTerminal(this.traffic.terminalOpen, gate.radius);
    }
    // Consecutive paints can present the same fixed tick while its successor runs.
    // The retained buffers already contain these exact poses and camera culling.
    const pendingJob = !this.inspection && alpha === 1 ? this.traffic.movement?.pendingId ?? 0 : 0;
    const goldenDoor = gate.goldenDoorActive;
    const diversionRevision = lanes?.diversionRevision ?? 0;
    const prepOnly = this.mode === 'play' && Crowd.renderMode === 'prep';
    if (pendingJob && this.paintedJob === pendingJob && this.paintedView === this.visibility.revision
      && this.paintedGoldenDoor === goldenDoor && this.paintedDiversionRevision === diversionRevision
      && lastTier === this.tier && this.paintedPrepOnly === prepOnly) {
      this.showBatches(dt, !prepOnly);
      return;
    }
    this.paintedPrepOnly = prepOnly;
    this.paintedJob = pendingJob;
    this.paintedView = this.visibility.revision;
    this.paintedGoldenDoor = goldenDoor;
    this.paintedDiversionRevision = diversionRevision;
    const rimSquared = gate.radius * gate.radius;
    let visible = 0;
    const groupCrowd = this.traffic.wheelPassengers.people;
    const possible = this.passengerSeats.length + this.traffic.people.length + groupCrowd.length
      + (plaza ? plaza.people.length + plaza.standing.occupied.length : 0);
    if (possible > this.placements.count) {
      const capacity = 2 ** Math.ceil(Math.log2(possible));
      this.placements.dispose(); this.gaits.dispose();
      this.placements = new InstanceStream(4, capacity);
      this.gaits = new InstanceStream(4, capacity);
      this.center.bindStreams(this.placements, this.gaits);
    }
    if (this.traffic.people.length > this.flyPlace.count) {
      const capacity = 2 ** Math.ceil(Math.log2(this.traffic.people.length));
      this.flyPlace.dispose(); this.flyGait.dispose(); this.tilts.dispose();
      this.flyPlace = new InstanceStream(4,capacity); this.flyGait = new InstanceStream(3,capacity);
      this.tilts = new InstanceStream(4,capacity);
      this.flying.bindStreams(this.flyPlace,this.flyGait,this.tilts);
    }
    if (this.inspection) {
      this.inspectionPhase = mod(this.inspectionPhase + 4.8 * 1.3 * dt, WALK_CYCLE);
      this.placements.setXYZW(0, 0, 0, Math.atan2(-.34, -.940425), 0);
      sampleWalk(this.gaits, 0, this.inspectionPhase, 1.3);
      this.gaits.setW(0, 1);
      visible = 1;
    }
    let air = 0;
    this.costumes?.begin();
    const gateVisible = !this.inspection && this.visibility.intersects(this.gateBounds.copy(this.traffic.bounds).translate(this.root.position));
    if (gateVisible) this.visibility.prepareGate(this.gateBounds);
    if (gateVisible) for (const p of this.traffic.people) {
      if (!p.weight) continue;
      const x = p.previousX + (p.x - p.previousX) * alpha;
      const z = p.previousZ + (p.z - p.previousZ) * alpha;
      const role = p.fare?.role ?? 0;
      // On the crossing tick, the interpolated body can still be inside the rim.
      const gold = goldenDoor && p.goldenExit && (!p.crossedExit || alpha === 1 || x*x + z*z >= rimSquared);
      const palette = passengerPalette(p.kind, role, gold);
      const f = p.tumble;
      if (f) {
        const y = f.previousY + (f.y - f.previousY) * alpha;
        if (!this.visibility.containsGate(centerX + x, centerZ + z, y) &&
          !this.visibility.containsGate(centerX + x, centerZ + z)) continue;
        if (this.tier !== 'point') {
          const q = alpha === 1 ? f.rotation : this.rotation.slerpQuaternions(f.previousRotation, f.rotation, alpha);
          this.tilts.setXYZW(air, q.x, q.y, q.z, q.w);
        }
        this.flyPlace.setXYZW(air, x, z, y - this.height * .5, palette);
        if (p.kind && !role && this.tier === 'walker') {
          const hats = this.getCostumes();
          hats.add(p.kind, x, z, this.height - this.headRadius, 0, 1, this.height * .5, alpha === 1 ? f.rotation : this.rotation, y - this.height * .5);
        }
        if (this.tier !== 'point') this.flyGait.setXYZ(air, f.phase, f.flail, f.pose);
        air++;
      } else {
        const floorY = p.previousFloorY + (p.floorY - p.previousFloorY) * alpha;
        if (!this.visibility.containsGate(centerX + x, centerZ + z, floorY + .68)) continue;
        const appear = p.previousAppearance + (p.appearance - p.previousAppearance) * alpha;
        if (appear < .001) continue;
        const appearance = appear * appear * (3 - 2 * appear);
        this.gaits.setW(visible, 2 * palette + appearance);
        const yaw = p.previousYaw + (p.yaw - p.previousYaw) * alpha;
        this.placements.setXYZW(visible, x, z, yaw, floorY);
        if (this.tier !== 'point') sampleWalk(this.gaits, visible, p.phase, p.gaitSpeed);
        if (p.kind && !role && this.tier === 'walker') {
          const head = this.height - this.headRadius + this.gaits.getY(visible);
          this.getCostumes().add(p.kind, x, z, head, yaw, appearance);
        }
        visible++;
      }
    }
    if (!this.inspection) for (const p of groupCrowd) {
      const x = p.previousX + (p.x - p.previousX) * alpha;
      const z = p.previousZ + (p.z - p.previousZ) * alpha;
      if (!this.visibility.contains(centerX + x, centerZ + z)) continue;
      this.placements.setXYZW(visible, x, z, p.yaw, 0);
      if (this.tier !== 'point') sampleWalk(this.gaits, visible, p.phase % WALK_CYCLE, p.speed);
      const gold = goldenDoor && p.goldenExit && (alpha === 1 || x*x + z*z >= rimSquared);
      this.gaits.setW(visible++, 2 * passengerPalette(Visitor.Walker, p.fare?.role ?? 0, gold) + p.scale);
    }
    if (plaza && !this.inspection) visible = this.drawPlaza(plaza, visible, alpha);
    this.dense?.draw(lanes, this.visibility, centerX, centerZ, alpha, this.tier === 'point');
    this.costumes?.end(!prepOnly);
    this.flying.count = air;
    if (air) {
      this.flyPlace.publish(air);
      if (this.tier !== 'point') this.flyGait.publish(air);
      if (this.tier !== 'point') this.tilts.publish(air);
    }
    for (const seat of this.passengerSeats) {
      const boat = seat.parent!;
      if (!seat.visible || !boat.visible || !boat.parent!.visible) continue;
      seat.updateWorldMatrix(true,false);
      const point = this.plazaPoint.setFromMatrixPosition(seat.matrixWorld);
      if (!this.visibility.contains(point.x,point.z,point.y+.5)) continue;
      const matrix = seat.matrixWorld.elements;
      const scale = Math.hypot(matrix[8],matrix[10]);
      this.placements.setXYZW(visible,point.x-this.root.position.x,point.z-this.root.position.z,
        Math.atan2(matrix[8],matrix[10]),point.y);
      this.gaits.setXYZW(visible++,0,0,0,scale);
    }
    this.center.count = visible;
    if (visible) {
      this.placements.publish(visible);
      this.gaits.publish(visible);
    }
    this.showBatches(dt, !prepOnly);
  }

  private showBatches(dt: number, submit: boolean) {
    const budget = this.mode === 'play' && Crowd.detailOverride === 'auto' ? this.meshBudget : undefined;
    budget?.beginFrame(dt);
    const gate = budget?.select('gate', this.tier, this.center.count + this.flying.count) ?? this.tier;
    this.center.show(gate, this.contact, submit);
    this.flying.show(gate, this.contact, submit);
    if (this.costumes) this.costumes.root.visible = gate === 'walker';
    if (this.dense) {
      this.dense.swimmers?.show(submit, this.voiceCamera);
      const { batch, street } = this.dense;
      batch.show(budget?.select('station', this.tier, batch.count) ?? this.tier, this.contact, submit);
      street.show(budget?.select('street', this.tier, street.count) ?? this.tier, this.contact, submit);
    }
  }

  private drawPlaza(plaza: PlazaQueue, visible: number, alpha: number) {
    const occupants = plaza.standing.occupied;
    for (const p of plaza.people) {
      if (p.consumed) continue;
      const dx = p.x - p.previousX, dz = p.z - p.previousZ;
      const x = p.previousX + alpha * dx, z = p.previousZ + alpha * dz;
      const y = p.previousFloorY + alpha * (p.floorY - p.previousFloorY);
      if (!this.visibility.contains(this.worldX+x, this.worldZ+z, y+.68)) continue;
      const scale = p.returning ? Math.min(1, p.age * 1.8) : 1;
      const yaw = p.atOpening ? Math.atan2(x, z) : Math.atan2(-dx, -dz);
      this.placements.setXYZW(visible, x, z, yaw, y);
      if (this.tier !== 'point') sampleWalk(this.gaits, visible, p.phase, p.speed);
      this.gaits.setW(visible++, 2 * VIP_PALETTE_STRIDE * (p.fare?.role ?? 0) + scale);
    }
    for (const spot of occupants) {
      const v = plaza.standing.point(spot, plaza.radius, this.plazaPoint);
      if (!this.visibility.contains(this.worldX + v.x, this.worldZ + v.z)) continue;
      this.placements.setXYZW(visible, v.x, v.z, Math.atan2(v.x,v.z), 0);
      this.gaits.setXYZW(visible++, 0, 0, 0, 2 * VIP_PALETTE_STRIDE * (spot.fare?.role ?? 0) + 1);
    }
    return visible;
  }

  private getCostumes() {
    if (!this.costumes) {
      this.costumes = new GuestCostumes(MAX_DOOR_CROWD + GUEST_SLOTS, TSL.workingToColorSpace(TSL.output, SRGBColorSpace));
      this.root.add(this.costumes.root);
    }
    return this.costumes;
  }

  prepare(renderer: WebGPURenderer) {
    if (this.root.visible && (this.center.usesSprites || this.flying.usesSprites || this.dense?.batch.usesSprites ||
      this.dense?.street.usesSprites || this.waiting?.batch.usesSprites)) this.atlas.bake(renderer);
  }

  dispose() {
    this.stopVoiceEvents?.();
    this.costumes?.dispose();
    this.center.dispose();
    this.flying.dispose();
    this.dense?.batch.dispose();
    this.dense?.swimmers?.dispose();
    this.dense?.street.dispose();
    this.waiting?.batch.dispose();
    this.waiting?.field.dispose();
    if (this.ownsAtlas) this.atlas.dispose();
  }
}
