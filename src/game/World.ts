import { WheelMovement } from './crowd/WheelMovement';
import {
  DirectionalLight, Group, HemisphereLight, Mesh, Points, NodeMaterial, OrthographicCamera,
  MathUtils, Scene, SRGBColorSpace, TSL, Vector2, Vector3, type Object3D, type WebGPURenderer,
} from 'three/webgpu';
import { restorePassengers } from './WorldPassengers';
import { EventCamera } from './EventCamera';
import { createEventScene } from './WorldEventScene';
import type { SceneRun } from './economy/SceneRun';
import type { PassengerFares, VipManifest } from './economy/PassengerFares';
import type { WorldSession } from './WorldSession';
export type { WorldSession } from './WorldSession';
import { StationMarkers } from './stations/StationMarkers';
import { stationLayout, type Slot } from './stations/StationLayout';
import { PlazaQueue, type PlazaSnapshot } from './stations/PlazaQueue';
import { WalkerStations } from './stations/WalkerStations';
import type { Entrance } from '#rules/arrivals/ArrivalService';
import type { Visitor } from '#rules/arrivals/Visitors';
import { Crowd } from './Crowd';
import { pavementGroupRadius } from './crowd/DensePassengers';
import { CityLandmark } from './CityLandmark';
import { createFloor, openStationFloor } from './Floor';
import { FieldManagers } from './managers/FieldManagers';
import { ManagerModels } from './managers/ManagerModels';
import { OfferBalloon } from './OfferBalloon';
import { gateAxis } from './gate/GateContact';
import { wheelFocusZoom, wheelViewHeight } from './gate/WheelFraming';
import { Gate } from './Gate';
import wheelTuning from './data/wheel-flow.json';
import { beat, travelScale, venueSwap } from './VenueTravel';
import { artBatches, createSceneArt } from './batch/SceneArt';
import { referenceSettings, type SceneSettings } from './settings';

const ELEVATION = Math.asin(0.815);
// Screen coordinates here are relative to the midpoint, in viewport fractions.
const rightStationFocus = new Vector2(0, .125);
const stationAnchorHeight = .16;
const displayOutput = TSL.workingToColorSpace(TSL.output, SRGBColorSpace);

export class World {
  readonly scene = new Scene();
  readonly managers = new ManagerModels(displayOutput);
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 90);
  readonly gate = new Gate();
  /** The gate and every station draw through these three meshes. */
  readonly art = createSceneArt(displayOutput);
  readonly fieldManagers = new FieldManagers(this.managers);
  private readonly landmark: CityLandmark;
  private session?: WorldSession;
  private crowdPreviewZoom = Infinity;
  stations?: WalkerStations;
  plaza?: PlazaQueue;
  private fares?: PassengerFares;
  private stationMarkers?: StationMarkers;
  /** The run revision the station markers were last coloured for. */
  private markedRevision = -1;
  private balloon?: OfferBalloon;
  private framedRadius = 0;
  private base = referenceSettings;
  /** Guide angle at the grip, advanced only by travel the gate accepts. */
  crankAngle?: number;
  crankRadius = 0;
  /** Rejected radians in the current drag, capped at the guide's full compression. */
  blockedCrankTravel = 0;
  atCrankStop = false;
  private handGrace = 0;
  get handDriven() { return this.handGrace > 0 || this.gate.coasts && Math.abs(this.gate.spin) > this.gate.normalCrankRating * .25; }
  get riderTipLeft() { return this.crowd.traffic.riderTipLeft; }
  get outsideGuests() { return this.crowd.traffic.outsideGuests; }
  get waitingAtDoor() { return this.crowd.traffic.waitingAtDoor + (this.plaza?.waitingAtDoor ?? 0); }
  get waitingOutside() { return this.crowd.traffic.waitingOutside + (this.plaza?.held ?? 0); }
  get baseRadius() { return this.base.radius; }
  get balloonOfferVisible() { return !!this.balloon?.offerVisible; }

  private readonly wheelMovement = new WheelMovement(() => {
    // An already accrued tick can start when the last job completes, even between paints.
    if (!this.session?.simulationPaused && this.accumulator >= 1/60) this.advanceTicks(12);
  });

  startRun(session: WorldSession, reason?: 'startup') {
    this.wheelMovement.flush();
    this.crowd.traffic.movement = this.wheelMovement;
    this.crowdPreviewZoom = Infinity;
    const travel = !!this.session && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.focusedStation = undefined;
    this.keepStationFraming = this.holdingStationView = false;
    this.setCrankPointer(undefined);
    this.handGrace = this.accumulator = 0;
    this.session = session;
    this.gate.readSuperDoor = () => session.activeSuperDoor;
    this.landmark.setCity(session.ownsFares ? undefined : session.landmarkCity);
    this.balloon ??= new OfferBalloon(this.gate, displayOutput);
    this.updateUpgrades(true);
    this.installLayout(stationLayout(session.ownsFares ? session.venue : session.run.def), travel);
    this.restorePassengers(session, reason);
    this.markStations(session.run);
  }

  poseVenueTravel(time: number) {
    const ring = travelScale(time, .24, .49);
    const door = travelScale(time, .19, .59);
    const walls = time < venueSwap ? 1 - beat(time, .19, .43) : beat(time, .55, .94);
    const viewSpan = Math.max(this.camera.right - this.camera.left, this.camera.top - this.camera.bottom) / this.camera.zoom;
    this.gate.poseTravel(ring, door, walls === 1 ? Infinity : Math.max(.01, walls * viewSpan * 1.5));
    this.landmark.root.scale.setScalar(travelScale(time, .18, .76, .44));
    this.stationMarkers?.poseTravel(time);
    this.openFloor?.poseTravel(time);
    this.people.visible = time < .17 || time >= 1.23;
    if (this.balloon) this.balloon.root.visible = this.people.visible;
  }

  private pendingUnpaid?: readonly number[];
  restoreUnpaid(counts: readonly number[]) { this.pendingUnpaid = counts.slice(); }
  departManualTrip(station: number) { this.stationMarkers?.services.get(station)?.departManualTrip(); }
  releaseWalkers(station: number, count: number) { this.stations!.returnWalkers(station, count); }

  unpaidWalkers(out: number[]) {
    const stations = this.stations!, plaza = this.plaza!;
    out.length = stations.count;
    for (let i = 0; i < out.length; i++) out[i] = stations.heldAt(i) + plaza.unpaidAt(i);
    for (const person of this.crowd.traffic.people) {
      if (person.station >= 0 && person.weight && (person.unpaidAtExit || (person.state !== 'leaving' && !person.tumble)))
        out[person.station] += person.weight;
    }
    return out;
  }

  restorePassengers(session: WorldSession, reason?: 'startup') {
    this.wheelMovement.flush();
    const restored = restorePassengers(session, this.pendingUnpaid, this.stationMarkers!, this.crowd.traffic, this.gate, reason === 'startup' && !session.ownsFares);
    this.pendingUnpaid = undefined;
    this.stations = restored.stations;
    this.plaza?.dense?.packed?.dispose();
    this.plaza = restored.plaza;
    this.fares = restored.fares;
  }

  private readonly shot = new EventCamera(ELEVATION, () => this.frameCamera());
  frameGoldenDoor(mix: number) {
    const { radius, height, offsetX, offsetZ } = this.gate;
    const span = 3.15 * radius / Math.min(1, this.aspect);
    // Look across the exit so the waiting queue stays behind the polished blades.
    this.shot.frame(offsetX, offsetZ, mix, span, .87, 2.35, height * .42);
  }
  setHarborSurface(geometry: import('three/webgpu').BufferGeometry) { this.stationMarkers?.setSurface(geometry); }
  setHarborTide(level: number, landingFreeboard?: number) { this.stationMarkers?.setTide(level, landingFreeboard); }

  eventScene() {
    return {frame:this.shot.frame, ...createEventScene(this.art, this.scene, this.camera, this.gate, slot => this.stationMarkers?.places[slot]?.center)};
  }

  previewLayout(layout: ReturnType<typeof stationLayout>, cycle = false) {
    this.wheelMovement.flush();
    this.crowd.apply(this.base);
    this.gate.setUpgrades({ gear: 0, motor: 0, blade: 0, size: 0, flywheel: 0 }, this.base, true);
    this.installLayout(layout);
    this.stationMarkers!.show(layout.places.map(() => 1));
    if (cycle) this.crowd.traffic.resize(0,this.gate.radius);
    else for (const service of this.stationMarkers!.services.values()) service.parkForPreview();
  }

  /** Drive an unassigned station in the layout lab with an isolated demonstration load. */
  tickLayoutPreview(dt: number) {
    this.stationMarkers!.previewArrivals(dt, () => this.crowd.traffic.resize(0,this.gate.radius), (index,count) => this.spawnFromStation(index,count,1));
  }

  private layoutZoom?: number;
  private elevation = ELEVATION;

  private openingCamera?: { zoom: number; yaw: number };

  private installLayout(layout: ReturnType<typeof stationLayout>, travel = false) {
    const fromX = this.focus.x + this.stationCameraOffset.x, fromZ = this.focus.y + this.stationCameraOffset.y;
    this.stationCameraOffset.set(0, 0);
    this.openingCamera = undefined;
    this.stationMarkers?.dispose();
    this.stationMarkers = new StationMarkers(this.art, layout.places);
    const ground = layout.places[0]?.ground;
    this.floor.visible = !ground?.spec.terraced;
    this.floor.material.color.set(ground?.spec.paving ?? this.base.floorColor);
    this.crowd.traffic.quay = ground?.closedEnd ? ground : undefined;
    this.crowd.passengerSeats = this.stationMarkers.passengerSeats;
    this.stationMarkers.place(this.gate.offsetX, this.gate.offsetZ, this.gate.radius);
    this.stationMarkers.apply(this.base);
    this.scene.add(this.stationMarkers.root);
    if (this.openFloorRadius !== undefined || layout.places.some(p => p.exit)) this.resizeOpenFloor(128);
    this.focus.set(this.gate.offsetX, this.gate.offsetZ);
    this.layoutZoom = layout.openingView?.zoom;
    this.elevation = layout.openingView?.elevation === undefined
      ? ELEVATION : MathUtils.degToRad(layout.openingView.elevation);
    if (layout.openingView) {
      const { focusDepth, zoom, yaw } = layout.openingView;
      this.focus.set(this.gate.offsetX + gateAxis.x * focusDepth, this.gate.offsetZ + gateAxis.z * focusDepth);
      const radians = yaw * Math.PI / 180;
      if (travel) {
        this.stationCameraOffset.set(fromX - this.focus.x, fromZ - this.focus.y);
        this.openingCamera = { zoom, yaw: radians };
      } else {
        this.camera.zoom = zoom;
        this.yaw = radians;
      }
    }
    this.frameCamera();
  }

  /**
   * For the save: the walkers each station is holding plus the walkers it sent that
   * have not got through the door yet. It changes nothing.
   */
  stationCredit(plaza?: PlazaSnapshot): number[] {
    if (!this.stations) throw new Error('World.stationCredit was called before startRun');
    const queued = (plaza ?? this.plazaSnapshot()).queued;
    return this.stations.snapshot().map((n, i) => n + queued[i]);
  }

  /** Physical walker bodies, from emergence through retirement, anywhere in the world. */
  liveWalkerCount() {
    const traffic = this.crowd.traffic;
    const plaza = this.plaza;
    let count = traffic.wheelPassengers.people.length + traffic.liveWalkers;
    if (plaza) {
      count += plaza.standing.occupied.length + (plaza.dense?.people.length ?? 0);
      for (const person of plaza.people) if (!person.consumed) count++;
    }
    return count;
  }

  /** Fill the plaza with ordinary, fare-bearing passengers for the console's FPS test. */
  fillWalkerCrowd(target: number) {
    this.wheelMovement.flush();
    const dense = this.plaza?.dense, fares = this.fares;
    if (!dense || !fares) throw new Error('Open a campaign level first.');
    this.wheelMovement.prewarm();
    const live = this.liveWalkerCount();
    const radius = pavementGroupRadius(target);
    const depth = this.gate.radius + 1 + radius;
    const origin = { x: depth * gateAxis.x, z: depth * gateAxis.z };
    const added = dense.unload(0, Math.max(0, target - live), false, origin);
    if (added) fares.release(0, added);

    this.openingCamera = undefined;
    this.focusedStation = undefined;
    this.keepStationFraming = this.holdingStationView = false;
    this.stationCameraOffset.set(0, 0);
    this.focus.set(this.gate.offsetX + origin.x, this.gate.offsetZ + origin.z)
      .clampScalar(-this.cameraReach, this.cameraReach);
    const dx = this.focus.x - this.gate.offsetX, dz = this.focus.y - this.gate.offsetZ;
    const reach = 2 + Math.max(Math.hypot(dx, dz) + this.gate.radius, Math.hypot(dx - origin.x, dz - origin.z) + radius);
    this.crowdPreviewZoom = Math.min(this.camera.right - this.camera.left, this.camera.top - this.camera.bottom) / (2 * reach);
    this.camera.zoom = this.crowdPreviewZoom;
    this.frameCamera();
    return live + added;
  }

  plazaSnapshot(): PlazaSnapshot {
    const saved = this.plaza!.snapshot();
    saved.stationDispatch = this.stations!.dispatchSnapshot();
    if (this.fares) saved.fares = this.fares.snapshot();
    for (const p of this.crowd.traffic.people) {
      if (p.station < 0 || !p.weight || (!p.unpaidAtExit && (p.state === 'leaving' || p.tumble))) continue;
      saved.queued[p.station] += p.weight;
      if (p.wheelGroup) {
        saved.wheelGroups ??= saved.queued.map(() => []);
        saved.wheelGroups[p.station].push(p.weight);
      }
    }
    return saved;
  }

  updateUpgrades(snap = false) {
    this.wheelMovement.flush();
    if (!this.session) return;
    const { run } = this.session;
    this.gate.setUpgrades(run.door, this.base, snap, run.motorMultiplier,
      run.dispatch === 'clock' && run.def.campaign ? wheelTuning.campaignTurbineWings : undefined, run.wheelParts);
    this.crowd.traffic.walkMultiplier = run.walkSpeed;
  }

  /** A locked station's marker is dimmed until the run unlocks it. */
  private markStations(run: SceneRun) {
    this.stationMarkers!.show(run.stationLevels);
    this.markedRevision = run.revision;
  }

  // The plaza accepts a full vehicle even when there is no free place at the wheel.
  private readonly stationRoom = () => {
    const limit = this.session?.run.liveWalkerLimit ?? Infinity;
    return Number.isFinite(limit) ? Math.max(0, limit - this.liveWalkerCount()) : Infinity;
  };
  private readonly acceptsWheelGroup = (weight: number) => this.crowd.traffic.wheelPassengers.canReceive(weight, this.gate);
  private readonly feedWheel = (index: number, weight: number, x: number, z: number, members?: readonly { x: number; z: number }[]) => {
    this.crowd.traffic.addAtWheel(index, weight, x, z, this.gate.radius, members);
  };

  private readonly spawnFromStation = (index: number, figures: number, weight: number, fareMultiplier = 1, vip: VipManifest | null = null, remaining = figures * weight) => {
    const place = this.stationMarkers!.places[index];
    const service = this.stationMarkers!.services.get(index);
    if (this.plaza?.restoringSubway(index) || this.plaza?.restoredVehicleLoad(index)) return 0;
    if (service) figures = service.available(figures, weight);
    // The tutorial's first five walkers use the physical stairs and door end to end.
    // As soon as the approach fills, the remaining passengers can still leave the station.
    let direct = figures;
    if (this.plaza) {
      direct = this.session!.run.def.id === 'level-1' && !this.session!.run.denseTraffic && this.plaza.held === 0
        ? Math.min(figures, this.crowd.room('road')) : 0;
      const sent = figures > direct ? this.plaza.unload(index, (figures - direct) * weight) : 0;
      figures = direct + sent / weight;
    }
    if (direct) this.crowd.traffic.addFromStation(index, place.center, direct, weight, this.gate.radius,
      place.exit, place.boardingExits ? place : undefined);
    const released = service ? service.take(figures, weight) : figures;
    if (released) this.fares?.release(index, released * weight, fareMultiplier, vip, remaining);
    return released;
  };

  private focusedStation?: number;
  private keepStationFraming = false;
  private readonly stationCameraOffset = new Vector2();
  private holdingStationView = false;
  private readonly markerProjection = new Vector3();

  /** Move the camera back to the crank using the existing station camera easing. */
  focusWheel() {
    this.focusedStation = undefined;
    this.keepStationFraming = this.holdingStationView = false;
    this.stationCameraOffset.x += this.focus.x - this.gate.offsetX;
    this.stationCameraOffset.y += this.focus.y - this.gate.offsetZ;
    this.focus.set(this.gate.offsetX, this.gate.offsetZ);
    // After a close inspection or a map-wide view, the whole crank gesture must fit and be legible.
    const zoom = wheelFocusZoom(this.camera, this.gate.radius);
    if (zoom !== this.camera.zoom) {
      this.camera.zoom = zoom;
      this.frameCamera();
    }
  }

  focusStation(index?: number, keepFraming = false) {
    this.focusedStation = index;
    this.keepStationFraming = keepFraming;
    if (index === undefined && !this.holdingStationView) this.settleStationView();
  }

  holdStationView() {
    this.holdingStationView = this.focusedStation !== undefined || this.stationCameraOffset.lengthSq() > 0;
    return this.holdingStationView;
  }

  releaseStationView() {
    if (this.holdingStationView && this.focusedStation === undefined) this.settleStationView();
    this.holdingStationView = false;
  }

  private settleStationView() {
    if (this.stationCameraOffset.lengthSq() === 0) return;
    const x = this.focus.x + this.stationCameraOffset.x, z = this.focus.y + this.stationCameraOffset.y;
    this.setPanFocus(x, z);
    // Keep the displayed position continuous. Only the remaining offset eases away.
    this.stationCameraOffset.set(x - this.focus.x, z - this.focus.y);
  }

  stationScreenBounds(index: number) {
    return this.stationMarkers?.screenBounds(index, this.camera);
  }

  setStationSlot(index: number, slot: Slot) {
    const markers = this.stationMarkers!;
    const place = markers.places[index];
    place.setSlot(slot);
    markers.place(this.gate.offsetX, this.gate.offsetZ, this.gate.radius, true);
    if (place.exit) {
      markers.apply(this.base);
      this.resizeOpenFloor(this.openFloorExtent);
    }
    this.frameCamera();
  }

  panToStation(index: number) {
    const place = this.stationMarkers!.places[index];
    this.setPanFocus(this.gate.offsetX + place.center.x, this.gate.offsetZ + place.center.z);
    this.frameCamera();
  }

  stationScreenPosition(index: number, height = stationAnchorHeight) {
    const center = this.stationMarkers?.places[index]?.center;
    if (!center) return;
    return this.markerProjection.set(this.gate.offsetX + center.x, height, this.gate.offsetZ + center.z).project(this.camera);
  }

  private followStation(dt: number) {
    if (this.holdingStationView || this.keepStationFraming) return;
    const center = this.focusedStation === undefined ? undefined : this.stationMarkers?.places[this.focusedStation]?.center;
    let x = center ? this.gate.offsetX + center.x - this.focus.x : 0;
    let z = center ? this.gate.offsetZ + center.z - this.focus.y : 0;
    if (center && this.focusedStation !== undefined && this.stationMarkers!.places[this.focusedStation].right) {
      const framing = this.screenToGroundOffset(rightStationFocus);
      const lift = stationAnchorHeight / Math.tan(this.elevation);
      x -= framing.x + lift * Math.sin(this.yaw);
      z -= framing.y + lift * Math.cos(this.yaw);
    }
    const offset = this.stationCameraOffset;
    if (offset.x === x && offset.y === z) return;
    const blend = 1 - Math.exp(-12 * dt);
    offset.x += (x - offset.x) * blend;
    offset.y += (z - offset.y) * blend;
    if (Math.hypot(x - offset.x, z - offset.y) < .008) offset.set(x, z);
    this.frameCamera();
  }

  stationAt(point: Vector2, minScreenRadius: number) {
    if (!this.stationMarkers) return undefined;
    const ground = this.screenToGroundOffset(point);
    const x = ground.x + this.focus.x + this.stationCameraOffset.x - this.gate.offsetX;
    const z = ground.y + this.focus.y + this.stationCameraOffset.y - this.gate.offsetZ;
    const hitRadius = Math.max(.8, minScreenRadius * (this.camera.right - this.camera.left) / this.camera.zoom);
    let nearest: number | undefined, best = Infinity;
    this.stationMarkers.places.forEach((p, i) => {
      const d = (p.center.x - x) ** 2 + (p.center.z - z) ** 2;
      if (d <= best && this.stationMarkers!.hit(i, x, z, hitRadius)) { best = d; nearest = i; }
      const mark = p.appearance?.landmark;
      if (mark) {
        const lift = mark.y / Math.tan(this.elevation), c = Math.cos(p.angle), s = Math.sin(p.angle);
        const dx = p.center.x + mark.x*c + mark.z*s - lift*Math.sin(this.yaw) - x;
        const dz = p.center.z + mark.z*c - mark.x*s - lift*Math.cos(this.yaw) - z;
        // The landmark is elevated. Its projected circle stays round, while
        // a circle on the pavement would miss the upper rim at shallow angles.
        const across = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
        const down = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) * Math.sin(this.elevation);
        const distance = across*across + down*down;
        if (distance < best && distance <= Math.max(hitRadius, mark.radius) ** 2) {
          best = distance;
          nearest = i;
        }
      }
    });
    return nearest;
  }

  crowdRoom(entrance: Entrance) { return this.crowd.room(entrance); }

  arrive(count: number, kind: Visitor, weight: number, entrance: Entrance) {
    return this.crowd.arrive(count, this.gate.radius, kind, weight, entrance);
  }
  private readonly crowd: Crowd;
  private readonly floor = createFloor();
  private readonly people = new Group();
  private openFloor?: ReturnType<typeof openStationFloor>;
  private openFloorRadius?: number;
  private openFloorExtent = 0;
  private readonly fill = new HemisphereLight(0xfffdfa, 0xfff7f0);
  private readonly key = new DirectionalLight(0xfffaf3);
  private accumulator = 0;
  private bufferHeight = 844;
  private aspect = 0.75;
  private readonly focus = new Vector2(0.105, 0.055);
  private readonly groundOffset = new Vector2();
  private yaw = 0;
  private inspecting = false;
  private closeUp = false;
  private readonly reference?: Crowd;

  constructor(initialSettings: SceneSettings = referenceSettings, compareHumans = false) {
    this.floor.name = 'Plaza floor';
    this.crowd = new Crowd(compareHumans ? 'lab' : 'play');
    if (compareHumans) {
      this.reference = new Crowd('reference', this.crowd.walkAtlas);
      this.reference.root.visible = false;
      this.scene.add(this.reference.root);
    }
    this.people.add(this.crowd.root, this.fieldManagers.mesh, this.fieldManagers.detail.ink, this.fieldManagers.detail.body);
    this.scene.add(this.people, this.floor, this.gate.root, this.fill, this.key);
    this.gate.join(this.art);
    this.landmark = new CityLandmark(this.art);
    this.gate.root.add(this.landmark.root);
    for (const batch of artBatches(this.art)) {
      batch.build();
      this.scene.add(batch.mesh);
    }
    // The canvas is the only color target. Shade in linear space and encode each
    // material at its output, avoiding Three's full-screen color conversion pass.
    this.scene.traverse(object => {
      if (!(object instanceof Mesh || object instanceof Points)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (material instanceof NodeMaterial) material.outputNode = displayOutput;
      }
    });
    this.apply(initialSettings);
    this.frameCamera();
  }

  apply(settings: SceneSettings) {
    this.wheelMovement.flush();
    this.base = settings;
    const azimuth = settings.lightAngle * Math.PI / 180;
    this.floor.material.color.set(this.stationMarkers?.places[0]?.ground?.spec.paving ?? settings.floorColor);
    this.fill.intensity = 3.23 - 0.58 * settings.contrast;
    this.key.intensity = 0.78 * settings.contrast;
    this.key.position.set(-Math.cos(azimuth), 1.55, -Math.sin(azimuth));
    const extent = this.crowd.extent;
    this.gate.apply(settings);
    this.stationMarkers?.apply(settings);
    this.updateUpgrades();
    this.crowd.apply(settings);
    this.reference?.apply(settings);
    if (this.crowd.extent !== extent) this.frameCamera();
  }

  setInspection(enabled: boolean, closeUp = false) {
    this.closeUp = closeUp;
    this.inspecting = enabled;
    this.gate.root.visible = !enabled;
    if (this.reference) this.reference.root.visible = enabled;
    this.frameCamera();
  }

  resize(width: number, height: number, bufferHeight: number) {
    this.bufferHeight = bufferHeight;
    this.aspect = width / height;
    this.frameCamera();
  }

  update(dt: number, simulationBudgetMs = Infinity) {
    this.wheelMovement.enabled = Number.isFinite(simulationBudgetMs) && typeof Worker !== 'undefined';
    if (this.wheelMovement.enabled) this.wheelMovement.check();
    else this.wheelMovement.flush();
    const displayDt = dt;
    // Keep presenting the scene without banking station dispatches while the player is away.
    const tick = 1 / 60;
    if (this.session?.simulationPaused) {
      dt = 0;
      this.accumulator %= tick;
    }
    this.accumulator = Math.min(this.accumulator + dt, 4 * tick);
    this.advanceTicks(simulationBudgetMs);
    if (this.session && this.session.run.revision !== this.markedRevision) this.markStations(this.session.run);
    if (this.session && this.gate.radius !== this.framedRadius) this.frameCamera();
    if (this.openingCamera) {
      const { zoom, yaw } = this.openingCamera;
      const blend = 1 - Math.exp(-12 * dt);
      this.camera.zoom = MathUtils.lerp(this.camera.zoom, zoom, blend);
      this.yaw = MathUtils.lerp(this.yaw, yaw, blend);
      if (Math.abs(this.camera.zoom - zoom) + Math.abs(this.yaw - yaw) < .001) {
        this.camera.zoom = zoom;
        this.yaw = yaw;
        this.openingCamera = undefined;
      }
      this.frameCamera();
    }
    this.followStation(dt);
    const alpha = Math.min(1, this.accumulator / tick);
    this.gate.present(this.wheelMovement.pending ? 0 : alpha);
    this.fieldManagers.update(dt, displayDt);
    this.balloon?.update(dt, this.session?.balloonOfferAmount ? this.session.balloonOfferUntil : 0, this.camera);
    this.crowd.update(dt, this.gate, this.wheelMovement.pending ? 1 : alpha, this.plaza);
    if (this.inspecting) this.reference?.update(dt, this.gate, alpha);
  }

  private advanceTicks(simulationBudgetMs: number) {
    const tick = 1/60;
    const deadline = simulationBudgetMs === Infinity ? Infinity : performance.now() + simulationBudgetMs;
    while (this.accumulator >= tick && !this.wheelMovement.pending) {
      this.session?.tick(tick);
      if (this.session?.simulationPaused) { this.accumulator = 0; break; }
      this.handGrace -= tick;
      const draining = this.session?.drainingLevel === true;
      const traffic = this.crowd.traffic;
      const doorQueue = this.waitingAtDoor;
      const effects = this.session?.run.effects;
      const seats = effects?.needsDoorQueueCapacity ? traffic.wheelPassengers.capacityPerTurn(this.gate) : 1;
      this.gate.update(tick, traffic.load, 1, draining);
      this.stationMarkers?.place(this.gate.offsetX, this.gate.offsetZ, this.gate.radius);
      if (this.openFloorRadius !== undefined) {
        const shift = this.gate.radius - this.openFloorRadius;
        this.floor.position.set(this.gate.offsetX + shift * gateAxis.x, 0, this.gate.offsetZ + shift * gateAxis.z);
      }
      if (this.stationMarkers && this.stations && this.session) {
        const event = this.session.ownsFares ? this.session.economy : undefined;
        for (const [index, service] of this.stationMarkers.services) {
          service.manualTrip = event?.manualTripProgress(index);
          const interval = event && service.manualTrip !== undefined ? event.cycleSeconds(index) : this.stations.currentTripSeconds(index);
          const restored = this.plaza?.restoredVehicleLoad(index) ?? 0;
          const held = service.manualTrip === undefined ? 0 : this.plaza?.dense?.waitingToExit(index) ?? 0;
          service.tick(tick, restored || (draining ? 0 : this.stations.readyAt(index) + held), interval);
        }
      }
      if (this.plaza) {
        this.plaza.radius = this.gate.radius;
        this.plaza.entryHalfGap = this.gate.entryHalfGap;
        this.plaza.standing.wallAngle = this.gate.wallAngle;
        this.plaza.standing.wallOffset = this.base.wallOffset;
        this.plaza.advance(tick, this.stationRoom(), this.stationMarkers?.services);
        if (!this.plaza.usingDenseTraffic) {
          this.plaza.feedWheel(this.crowd.room('plaza'), this.feedWheel, this.acceptsWheelGroup);
        }
      }
      if (!draining) this.stations?.tick(tick, this.stationRoom, this.spawnFromStation, this.stationMarkers?.services, doorQueue, seats);
      this.crowd.tick(this.gate, tick, this.plaza?.nearbyWalkers);
      this.accumulator -= tick;
      // Present this tick when the real-time catch-up budget is spent. Keep
      // the unprocessed time for the next frame and each paid crossing intact.
      if (this.accumulator >= tick && deadline !== Infinity && performance.now() >= deadline) break;
    }
  }

  balloonOfferAt(point: Vector2) {
    return this.balloon?.offerAt(point, this.camera, this.session?.balloonOfferUntil);
  }

  private doorPointerOffset(point: Vector2) {
    const ground = this.screenToGroundOffset(point);
    // Intersect the plane of the crank dial, which sits on top of the door.
    const lift = this.session ? this.gate.height / Math.tan(this.elevation) : 0;
    const x = ground.x + this.focus.x + this.stationCameraOffset.x + lift * Math.sin(this.yaw) - this.gate.offsetX;
    const z = ground.y + this.focus.y + this.stationCameraOffset.y + lift * Math.cos(this.yaw) - this.gate.offsetZ;
    return ground.set(x, z);
  }

  hitsDoor(point: Vector2) {
    return !this.inspecting && this.doorPointerOffset(point).length() <= this.gate.radius;
  }

  doorPointerAngle(point: Vector2) {
    const offset = this.doorPointerOffset(point);
    this.crankRadius = offset.length();
    if (this.crankRadius < .15) return undefined;
    return Math.atan2(offset.x, offset.y);
  }

  setCrankPointer(angle: number | undefined) {
    this.blockedCrankTravel = 0;
    this.atCrankStop = false;
    this.crankAngle = angle;
  }

  crank(delta: number, seconds: number) {
    if (delta > 0) this.session?.away.recordInput();
    if (this.session?.simulationPaused) return false;
    if (this.session && delta < 0) {
      this.blockedCrankTravel = Math.min(Math.PI / 4, this.blockedCrankTravel - delta);
      if (this.blockedCrankTravel >= Math.PI / 30) this.atCrankStop = true;
      return false;
    }
    this.blockedCrankTravel = Math.max(0, this.blockedCrankTravel - Math.max(0, delta) * 3);
    if (this.blockedCrankTravel === 0) this.atCrankStop = false;
    this.handGrace = .35;
    if (this.crankAngle !== undefined) this.crankAngle += delta;
    this.gate.crank(delta, seconds);
    return delta > 0;
  }

  async warmUp(renderer: WebGPURenderer) {
    this.crowd.walkAtlas.bake(renderer);
    await Promise.all([this.balloon?.prepare(), this.stationMarkers?.ready, this.fieldManagers.prepare()]);
    await this.managers.warmUp(renderer);
    await this.fieldManagers.detail.warmUp();
    // compileAsync skips hidden objects, including inactive crowd tiers and flyers.
    const hidden: Object3D[] = [];
    this.scene.traverse(object => {
      if (!object.visible) {
        hidden.push(object);
        object.visible = true;
      }
    });
    const cards = this.fieldManagers.mesh.geometry;
    const cardCount = cards.instanceCount;
    cards.instanceCount = Math.max(1, cardCount);
    try {
      await renderer.compileAsync(this.scene, this.camera);
    } finally {
      cards.instanceCount = cardCount;
      for (const object of hidden) object.visible = false;
    }
  }

  prepare(renderer: WebGPURenderer) {
    this.crowd.prepare(renderer);
    this.fieldManagers.selectDetail(this.camera, this.bufferHeight);
  }

  zoomCamera(before: Vector2, after: Vector2, scale: number) {
    this.openingCamera = undefined;
    const anchor = this.screenToGroundOffset(before);
    const x = this.focus.x + anchor.x, z = this.focus.y + anchor.y;
    this.camera.zoom = MathUtils.clamp(this.camera.zoom * scale, this.minimumZoom(), 5);
    const offset = this.screenToGroundOffset(after);
    this.setPanFocus(x - offset.x, z - offset.y);
    this.frameCamera();
  }

  panCamera(screenDelta: Vector2) {
    if (this.holdingStationView && this.camera.zoom > (this.layoutZoom ?? 1)) this.releaseStationView();
    const delta = this.screenToGroundOffset(screenDelta);
    if (this.holdingStationView) {
      this.stationCameraOffset.sub(delta);
    } else {
      this.setPanFocus(this.focus.x - delta.x, this.focus.y - delta.y);
    }
    this.frameCamera();
  }

  private setPanFocus(x: number, z: number) {
    const { x: nx, z: nz } = gateAxis;
    const cx = this.gate.offsetX, cz = this.gate.offsetZ;
    const distance = (x - cx) * nx + (z - cz) * nz;
    const reach = this.cameraReach - Math.max(Math.abs(cx), Math.abs(cz));
    const depth = MathUtils.clamp(distance, -reach, reach);
    const normalZoom = this.layoutZoom ?? 1;
    let minSide = 0, maxSide = 0;
    if (this.stationMarkers && this.camera.zoom > normalZoom) {
      // Distance from the center to a screen edge, walking perpendicular to the rail.
      const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw);
      const across = Math.abs(nz * cos + nx * sin);
      const down = Math.abs(nz * sin - nx * cos) * Math.sin(this.elevation);
      const halfView = .5 / normalZoom / Math.max(across / (this.camera.right - this.camera.left),
        down / (this.camera.top - this.camera.bottom));
      const cropped = 1 - normalZoom / this.camera.zoom;
      const margin = .8;
      const left = margin - this.stationMarkers.sideMin, right = margin + this.stationMarkers.sideMax;
      // Reveal the cropped portion on each side, stopping at the edge of the playable area.
      minSide = -Math.min(left, Math.max(left, halfView) * cropped);
      maxSide = Math.min(right, Math.max(right, halfView) * cropped);
    }
    const end = this.gate.lastWallManagerSpot;
    if (end) maxSide = Math.max(maxSide, end.x * nz - end.z * nx);
    const side = MathUtils.clamp((x - cx) * nz - (z - cz) * nx, minSide, maxSide);
    this.focus.set(cx + depth * nx + side * nz, cz + depth * nz - side * nx);
  }

  moveCamera(before: Vector2, after: Vector2, scale: number, angle: number) {
    // Keep the ground point under the gesture attached to its moving midpoint.
    if (this.inspecting) return;
    this.focus.add(this.screenToGroundOffset(before));
    this.yaw += angle;
    const minZoom = this.minimumZoom();
    this.camera.zoom = MathUtils.clamp(this.camera.zoom * scale, minZoom, 5);
    this.focus.sub(this.screenToGroundOffset(after)).clampScalar(-this.crowd.extent, this.crowd.extent);
    if (scale < 1 && this.camera.zoom === minZoom) this.focus.set(0, 0);
    this.frameCamera();
  }

  private get cameraReach() {
    const end = this.gate.lastWallManagerSpot;
    return Math.max(this.crowd.extent, this.stationMarkers?.reach ?? 0,
      end ? Math.hypot(end.x, end.z) + Math.max(Math.abs(this.gate.offsetX), Math.abs(this.gate.offsetZ)) : 0);
  }
  private minimumZoom() {
    const height = Math.max(12.85, 7.65 / this.aspect);
    // A centered overview must fit even after rotating into the narrow portrait axis.
    return Math.min(this.crowdPreviewZoom, .65, this.layoutZoom ?? .65, this.crowd.overviewZoom(height * this.aspect, height, this.yaw, this.elevation));
  }

  screenToGroundOffset(point: Vector2) {
    const right = point.x * (this.camera.right - this.camera.left) / this.camera.zoom;
    const down = point.y * (this.camera.top - this.camera.bottom) / (this.camera.zoom * Math.sin(this.elevation));
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    return this.groundOffset.set(right * cos + down * sin, down * cos - right * sin);
  }

  private sceneZoom?: number;

  private resizeOpenFloor(extent: number) {
    this.floor.geometry.dispose();
    this.openFloor = openStationFloor(this.stationMarkers!.places, extent);
    this.floor.geometry = this.openFloor.geometry;
    this.openFloorExtent = extent;
    this.openFloorRadius = this.gate.radius;
    this.floor.scale.setScalar(1);
  }

  private frameCamera() {
    // Match the 3:4 drawing at its native aspect. On portrait phones, let the
    // outer stretches of straight wall crop before shrinking the entire scene.
    const zoom = this.inspecting && this.closeUp;
    this.framedRadius = this.gate.radius;
    this.landmark.place(this.framedRadius);
    const growth = this.session ? this.gate.radius - this.base.radius : 0;
    const normalHeight = zoom
      ? Math.max(2.1, 2.55 / this.aspect)
      : wheelViewHeight(this.aspect, this.layoutZoom ?? 1, growth);
    // Inspection always uses the authored comparison scale. Remember the scene zoom.
    if (this.inspecting) {
      if (this.sceneZoom === undefined) this.sceneZoom = this.camera.zoom;
      this.camera.zoom = 1;
    } else {
      this.camera.zoom = Math.max(this.minimumZoom(), this.sceneZoom ?? this.camera.zoom);
      this.sceneZoom = undefined;
      this.focus.clampScalar(-this.cameraReach, this.cameraReach);
    }
    const height = this.shot.span === undefined ? normalHeight : MathUtils.lerp(normalHeight, this.shot.span * this.camera.zoom, this.shot.mix);
    const width = height * this.aspect;
    const x = this.inspecting ? 0 : MathUtils.lerp(this.focus.x + this.stationCameraOffset.x, this.shot.x, this.shot.mix);
    const y = this.inspecting ? 0.55 : this.shot.mix * this.shot.height;
    const z = this.inspecting ? 0 : MathUtils.lerp(this.focus.y + this.stationCameraOffset.y, this.shot.z, this.shot.mix);
    const elevation = zoom ? Math.PI / 10 : MathUtils.lerp(this.elevation, this.shot.elevation, this.shot.mix);
    const span = height / this.camera.zoom;
    const reach = this.shot.clipReach(span, elevation);
    const cameraDistance = Math.max(20, reach);
    this.camera.near = Math.max(.1, cameraDistance - reach);
    this.camera.far = cameraDistance + Math.max(70, reach);
    const distance = cameraDistance * Math.cos(elevation);
    // Preserve the original clay patch at game scale and cover every legal pan.
    const viewRadius = span * Math.hypot(this.aspect, 1 / Math.sin(elevation)) * .5;
    const floorReach = Math.max(Math.abs(x), Math.abs(z)) + viewRadius + 2;
    if (this.openFloorRadius !== undefined) {
      if (floorReach + this.gate.radius > this.openFloorExtent * .8) this.resizeOpenFloor(2 * (floorReach + this.gate.radius));
      const shift = this.gate.radius - this.openFloorRadius;
      this.floor.position.set(this.gate.offsetX + shift * gateAxis.x, 0, this.gate.offsetZ + shift * gateAxis.z);
    } else this.floor.scale.setScalar(Math.max(1, floorReach / 24));
    if (!this.inspecting) this.gate.coverGround(Math.hypot(x, z) + viewRadius + 10);
    const cameraYaw = this.inspecting ? 0 : this.shot.heading(this.yaw);
    this.camera.position.set(x + distance * Math.sin(cameraYaw), y + cameraDistance * Math.sin(elevation),
      z + distance * Math.cos(cameraYaw));
    this.camera.lookAt(x, y, z);
    this.camera.left = -width / 2;
    this.camera.right = width / 2;
    this.camera.top = height / 2;
    this.camera.bottom = -height / 2;
    this.camera.updateProjectionMatrix();
    this.crowd.setInspection(this.inspecting, this.reference ? -width / 4 : 0);
    this.crowd.setCamera(this.camera, this.bufferHeight);
    this.reference?.setInspection(this.inspecting, width / 4);
  }

  dispose() {
    this.wheelMovement.dispose();
    this.plaza?.dense?.packed?.dispose();
    this.landmark.dispose();
    this.fieldManagers.dispose();
    this.managers.dispose();
    this.balloon?.dispose();
    this.stationMarkers?.dispose();
    this.gate.dispose();
    for (const batch of artBatches(this.art)) batch.dispose();
    this.crowd.dispose();
    this.reference?.dispose();
    this.floor.geometry.dispose();
    this.floor.material.dispose();
    this.key.dispose();
    this.fill.dispose();
  }
}
