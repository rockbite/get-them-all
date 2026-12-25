import { stationTravelScale } from '../VenueTravel';
import type { ClayPart } from '../batch/ClayBatch';
import { Box3, type Camera, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu';
import type { SceneSettings } from '../settings';
import { artBatches, type SceneArt } from '../batch/SceneArt';
import { stationFootprintRadius, type StationPlace } from './StationLayout';
import { gateAxis } from '../gate/GateContact';
import { AircraftStand } from './AircraftStand';
import { jumbo, twinProp } from './AircraftTypes';
import { RooftopHelipad } from './RooftopHelipad';
import { StarshipPad } from './StarshipPad';
import { ZeppelinDock } from './ZeppelinDock';
import { LocalTrainPlatform } from './LocalTrainPlatform';
import { CommuterPlatform } from './CommuterPlatform';
import { HarborScenery } from '../layouts/HarborScenery';
import { fleetPaints } from '../layouts/HarborGround';
import { RescueBoat } from './RescueBoat';
import { FerrySlip } from './FerrySlip';
import { StationTripRing } from './StationTripRing';
import type { EventWorldSession } from '../WorldSession';
import { TransportStop } from './TransportStop';
import { AmbulanceBay } from './AmbulanceBay';
import { BusStop } from './BusStop';
import { SubwayEntrance } from './SubwayEntrance';
import { stationColors } from './stationColors';
import { registerVehicleAudio } from '../../audio/VehicleAudioSources';

const ground = new Color(0xf4e7d9);

/** The level's retained station art. Places are always indexed by economy station. */
export class StationMarkers {
  readonly root = new Group();
  readonly ready: Promise<void[]>;
  private readonly discs;
  private readonly authoredScales = new Map<StationPlace, Group['scale']>();
  private readonly discIndices: number[] = [];
  private readonly clip = new Matrix4();
  private readonly bounds = new Box3();
  private readonly landmarkCenter = new Vector3();
  private readonly entrances = new Map<StationPlace, SubwayEntrance | BusStop | AmbulanceBay | FerrySlip | RescueBoat | CommuterPlatform | LocalTrainPlatform | StarshipPad | ZeppelinDock | RooftopHelipad | AircraftStand>();
  readonly passengerSeats: RescueBoat['seats'] = [];
  readonly services = new Map<number, TransportStop>();
  /** How many parts each shared batch held before this level's stations joined it. */
  private disposed = false;
  private readonly before: number[];
  private readonly clayParts: ClayPart[];
  setSurface(geometry: import('three/webgpu').BufferGeometry) {
    if (this.harbor) this.harbor.setSurface(geometry);
    else geometry.dispose();
  }
  private landingFreeboard = .25;
  setTide(level: number, landingFreeboard = .25) {
    if (!this.harbor) return;
    if (!this.harbor.setTide(level) && this.landingFreeboard === landingFreeboard) return;
    this.landingFreeboard = landingFreeboard;
    for (const entrance of this.entrances.values())
      if (entrance instanceof RescueBoat) entrance.setWaterHeight(this.places[0].ground!.waterY, this.landingFreeboard);
  }
  private readonly harbor?: HarborScenery;
  private radius = -1;
  reach = 0;
  sideMin = 0;
  sideMax = 0;
  private readonly matrix = new Matrix4();
  private readonly color = new Color();

  private readonly tripRings: StationTripRing[];
  private readonly stopAudio: () => void;

  constructor(private readonly art: SceneArt, readonly places: StationPlace[],
    private readonly tripClock?: Pick<EventWorldSession['economy'], 'manualTripProgress'>) {
    this.before = artBatches(art).map(batch => batch.size);
    this.tripRings = tripClock ? places.map(place => new StationTripRing(art.ground, place)) : [];
    for (const ring of this.tripRings) this.root.add(ring.part);
    const discCount = places.filter(p => p.type === 'disc').length;
    if (discCount) {
      const material = new MeshStandardNodeMaterial({ roughness: .9 });
      material.outputNode = art.output;
      this.discs = new InstancedMesh(new CylinderGeometry(.58, .62, .15, 24), material, discCount);
      this.discs.geometry.computeBoundingBox();
      this.discs.name = 'Station discs';
      this.root.add(this.discs);
    }
    if (places[0]?.ground) {
      this.harbor = new HarborScenery(places[0].ground, art, places);
      this.root.add(this.harbor.root);
    }
    for (const place of places) {
      if (place.type === 'disc') continue;
      const entrance = place.appearance?.model === 'rescue-boat'
        ? new RescueBoat(art,place.appearance.paint ?? fleetPaints.Coral)
        : place.type === 'jumbo' || place.type === 'twin-prop'
        ? new AircraftStand(art, place.type === 'jumbo' ? jumbo : twinProp)
        : new ({ subway: SubwayEntrance, bus: BusStop, ambulance: AmbulanceBay, zeppelin: ZeppelinDock, starship: StarshipPad, ferry: FerrySlip, train: CommuterPlatform, 'local-train': LocalTrainPlatform, helipad: RooftopHelipad }[place.type])(art);
      if (entrance instanceof RescueBoat) this.passengerSeats.push(...entrance.seats);
      if (entrance instanceof TransportStop) this.services.set(place.index, entrance);
      this.entrances.set(place, entrance);
      this.authoredScales.set(place, entrance.root.scale.clone());
      this.root.add(entrance.root);
    }
    const stations = [...this.entrances.values()];
    const boats = stations.filter(s => s instanceof RescueBoat);
    const ready = stations.filter(s => s instanceof AircraftStand).map(s => s.ready);
    if (boats.length) ready.push(Promise.all(boats.map(s => s.ready)).then(() => {
      if (!this.disposed) art.clay.build();
    }));
    this.ready = Promise.all(ready);
    this.stopAudio = registerVehicleAudio(this.root, this.services, this.places);
    this.clayParts = art.clay.partsSince(this.before[0]);
    for (const batch of artBatches(art)) batch.build();
  }

  apply(settings: SceneSettings) {
    for (const entrance of this.entrances.values()) entrance.apply(settings);
    for (const ring of this.tripRings) ring.apply(settings);
  }

  place(x: number, z: number, radius: number, force = false) {
    this.root.position.set(x, 0, z);
    if (this.radius === radius && !force) return;
    this.radius = radius;
    this.reach = 0;
    this.sideMin = -radius;
    this.sideMax = radius;
    let disc = 0;
    for (const p of this.places) {
      this.reach = Math.max(this.reach, p.place(radius));
      const side = p.center.x * gateAxis.z - p.center.z * gateAxis.x;
      const managerSide = p.managerPosition.x * gateAxis.z - p.managerPosition.z * gateAxis.x;
      const footprint = stationFootprintRadius[p.type];
      this.sideMin = Math.min(this.sideMin, side - footprint, managerSide);
      this.sideMax = Math.max(this.sideMax, side + footprint, managerSide);
      this.tripRings[p.index]?.placeAtStation();
      const { x, z } = p.center, entrance = this.entrances.get(p);
      if (entrance) {
        entrance.root.rotation.y = p.angle;
        entrance.root.position.set(x, 0, z);
        if (entrance instanceof RescueBoat && p.ground?.spec.terraced)
          entrance.setWaterHeight(p.ground.waterY, this.landingFreeboard);
      } else {
        this.discIndices[p.index] = disc;
        this.discs!.setMatrixAt(disc++, this.matrix.makeTranslation(x, .085, z));
      }
    }
    this.harbor?.place(radius);
    const shore = this.places[0]?.ground?.spec.shore;
    if (shore) for (const row of shore) {
      if (row.depth < 0) continue;
      this.reach = Math.max(this.reach, Math.hypot(radius + row.depth, Math.max(-row.left,row.right)));
      this.sideMin = Math.min(this.sideMin,row.left);
      this.sideMax = Math.max(this.sideMax,row.right);
    }
    if (this.discs) {
      this.discs.instanceMatrix.needsUpdate = true;
      this.discs.computeBoundingSphere();
    }
  }

  poseTravel(time: number) {
    for (const place of this.places) {
      const scale = stationTravelScale(time, place.index, this.places.length);
      const entrance = this.entrances.get(place);
      if (entrance) {
        entrance.root.scale.copy(this.authoredScales.get(place)!).multiplyScalar(scale);
      } else {
        this.matrix.makeScale(scale, scale, scale).setPosition(place.center.x, .085 * scale, place.center.z);
        this.discs!.setMatrixAt(this.discIndices[place.index], this.matrix);
      }
    }
    if (this.discs) this.discs.instanceMatrix.needsUpdate = true;
  }

  previewArrivals(dt: number, reset:()=>void, release: (index:number,count:number)=>void) {
    for (const [index,service] of this.services) {
      const previous = service.phase;
      service.tick(Math.min(dt,1/15),6,this.places.length===1 ? 16 : 10+index*1.45);
      if (this.places.length===1 && previous==='away' && service.phase==='arriving') reset();
      if (service.dispatchLimit) release(index,Math.min(2,service.dispatchLimit));
    }
  }

  updateTrips() {
    if (!this.tripClock) return;
    for (let i = 0; i < this.tripRings.length; i++) this.tripRings[i].update(this.tripClock.manualTripProgress(i));
  }

  hit(index: number, x: number, z: number, radius: number) {
    return this.places[index].hit(x, z, radius) || this.tripRings[index]?.hit(x, z, radius);
  }

  /** Project only the station art. The ground shadow and passing walkers do not move its badge. */
  screenBounds(index: number, camera: Camera) {
    const entrance = this.entrances.get(this.places[index]);
    const mesh = entrance?.model ?? this.discs;
    if (!mesh?.geometry.boundingBox) return;
    this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    if (!entrance) {
      this.discs!.getMatrixAt(this.discIndices[index], this.matrix);
      this.clip.multiply(this.matrix);
    }
    const box = entrance && 'markerBounds' in entrance ? entrance.markerBounds : mesh.geometry.boundingBox;
    const bounds = this.bounds.copy(box).applyMatrix4(this.clip);
    // A packaged landmark can rise well above the host platform. Include its
    // projected silhouette so the upgrade prompt clears the model.
    const mark = this.places[index].appearance?.landmark;
    if (mark) {
      const center = this.landmarkCenter.set(mark.x, mark.y, mark.z).applyMatrix4(this.clip);
      const projection = camera.projectionMatrix.elements;
      const rx = mark.radius * projection[0], ry = mark.radius * projection[5];
      bounds.min.x = Math.min(bounds.min.x, center.x - rx);
      bounds.max.x = Math.max(bounds.max.x, center.x + rx);
      bounds.min.y = Math.min(bounds.min.y, center.y - ry);
      bounds.max.y = Math.max(bounds.max.y, center.y + ry);
    }
    return bounds;
  }

  show(levels: readonly number[]) {
    this.harbor?.setOpenBerths(levels);
    let disc = 0;
    for (const p of this.places) {
      const open = levels[p.index] > 0, entrance = this.entrances.get(p);
      if (entrance) entrance.show(open);
      else {
        this.color.setHex(stationColors[p.index % stationColors.length]);
        if (!open) this.color.lerp(ground, .6);
        this.discs!.setColorAt(disc++, this.color);
      }
    }
    if (this.discs?.instanceColor) this.discs.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.disposed = true;
    this.stopAudio();
    this.harbor?.dispose();
    this.root.removeFromParent();
    for (const entrance of this.entrances.values()) entrance.dispose();
    for (const ring of this.tripRings) ring.part.dispose();
    this.art.clay.replaceParts(this.clayParts, []);
    this.art.ground.truncate(this.before[1]);
    this.art.shadows.truncate(this.before[2]);
    this.discs?.geometry.dispose();
    this.discs?.material.dispose();
    this.discs?.dispose();
  }
}
