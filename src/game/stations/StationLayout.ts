import { fleetPaints, HarborGround, type HarborSpec } from '../layouts/HarborGround';
import { t, type Message } from '../../localization';
import { CubicBezierCurve3, MathUtils, type Vector3 } from 'three/webgpu';
import type { TransferExit } from './TransferShelter';
import { twinProp, jumbo } from './AircraftTypes';
import { stationColors } from './stationColors';
import layoutFile from '../data/station-layouts.json';
import type { LevelDef } from '../economy/types';
import { gateAxis } from '../gate/GateContact';
import { managerClearanceRadius } from '../managers/ManagerClearance';
import { isRightStation, outerRadius, stationCenter } from './WalkerStations';

export const subway = {
  name: 'Subway' as const, questIcon: 'quest-subway', palette: 0, halfWidth: 1.30, halfLength: 1.28, rim: .16, steps: 7, rise: .20,
  /** Deepest tread. Local -Z faces the door. */
  spawnZ: .90,
};

export const bus = {
  name: 'Bus Stop' as const, questIcon: 'quest-bus-stop', palette: 1,
  length: 4.3, halfTrack: .65, doorXs: [-1.20, 1.38], doorSides: [1, -1], doorWidth: 1.24,
  // Model coordinates relative to the stop; the nose is at the rounded end of the road.
  parkedX: -.72, travel: 18,
};
export const ambulance = {
  name: 'Ambulance Bay' as const, questIcon: 'quest-ambulance', palette: 7, rear: 1.49, travel: 12, transfer: { x: 2.00, z: -1.90 },
};
export const ferry = {
  name: 'Ferry Slip' as const, questIcon: 'quest-ferry-slip', palette: 2, parkedX: .20, travel: 17,
  gangwayX: .52, plankWidth: 1.14, hingeZ: -.46, deckY: .492,
};

export const train = {
  name: 'Shinkansen' as const, questIcon: 'quest-commuter-platform', palette: 3,
  parkedX: 0, travel: -5.1, portalX: -1.95, doors: [-.70, .38], doorWidth: .88,
  halfWidth: .61, deckY: .26, noseX: 2.27,
};

export const localTrain = {
  name: 'Local Train' as const, questIcon: 'quest-local-locomotive', palette: 8,
  doors: [-4.34, -1.49], doorWidth: .69, deckY: .44, platformHeight: .29, platformEnd: -.57,
  approach: -15, trackStart: -21, bufferX: 3.08,
};

const gangwayRun = 1.53, cabinFloor = .76, landingHeight = .118;
export const zeppelin = {
  name: 'Zeppelin Dock' as const, questIcon: 'quest-zeppelin', palette: 9,
  axisY: 2.48, doorX: .24, floorY: cabinFloor, thresholdZ: 1.06, mastX: 4.20,
  gangwayRun, landingHeight, landingZ: 1.06 + gangwayRun + .24,
  gangwayLength: Math.hypot(gangwayRun,cabinFloor-landingHeight),
  gangwayAngle: Math.atan2(cabinFloor-landingHeight,gangwayRun),
};

export const starship = {
  name: 'Stage 0' as const, questIcon: 'quest-starship', palette: 10,
  heightScale: 1.32, mastX: -.98, shipX: .84, towerHeight: 7.85, boosterHeight: 3.90,
};

export const helipad = {
  name: 'Rooftop Helipad' as const, questIcon: 'quest-rooftop-helipad', palette: 4, yaw: 48, transfer: { x: -.72, z: 2.56 },
  radius: 1.80, height: .19, doorX: -.04, thresholdZ: .47, cabinFloor: .48,
};

export interface Slot { depth: number; side: number; yaw: number }
export interface StationBinding {
  slot: number; type: string; model?: string; paint?: string;
  /** Optional elevated model outside the original platform footprint, in station space. */
  landmark?: { x: number; y: number; z: number; radius: number; footprintRadius?: number };
  deckHeight?: number;
  managerSpot?: { x: number; z: number };
}
export interface Layout {
  packageOnly?: boolean;
  terrain?: HarborSpec;
  slots: Slot[];
  stations: Record<string, StationBinding>;
  openingView: { elevation?: number; focusDepth: number; zoom: number; yaw: number };
}
export const layouts: Readonly<Record<string, Layout>> = layoutFile;
type LevelStations = Pick<LevelDef, 'id' | 'layoutId'> & { sceneLayout?: Layout; stationIcon?: (slot: number) => string | undefined; translateStationName?: (name: string) => string; stations: readonly { id: string }[] };
type Placement = Omit<Layout, 'openingView'> & Partial<Pick<Layout, 'openingView'>>;

function layoutFor(level: LevelStations) {
  if (level.sceneLayout) return level.sceneLayout;
  if (level.layoutId === undefined) return undefined;
  if (!Object.hasOwn(layouts, level.layoutId)) throw new Error('Unknown layout ' + level.layoutId + ' for ' + level.id);
  return layouts[level.layoutId];
}

const stationArt = { subway, bus, starship, zeppelin, ambulance, ferry, train, 'local-train': localTrain, helipad, 'twin-prop': twinProp, jumbo, disc: undefined };
type StationType = keyof typeof stationArt;

// World-space radii measured from each station's layout origin.
export const stationFootprintRadius = {
  disc: .95,
  subway: Math.hypot(subway.halfWidth, subway.halfLength) + .19,
  bus: bus.length / 2 + .8,
  ambulance: 2.83,
  ferry: 2.55,
  train: 3.33,
  'local-train': 4.72,
  helipad: helipad.radius + .24,
  'twin-prop': Math.max(twinProp.length, twinProp.span) * twinProp.scale / 2 + .53,
  jumbo: Math.max(jumbo.length, jumbo.span) * jumbo.scale / 2 + .55,
  zeppelin: 4.73,
  starship: 2.32,
} satisfies Record<StationType, number>;

function isStationType(type: string): type is StationType {
  return Object.hasOwn(stationArt, type);
}

function typeFor(layout: Placement | undefined, id: string): StationType {
  const type = layout?.stations[id]?.type;
  if (type === undefined) return 'disc';
  if (isStationType(type)) return type;
  throw new Error('Unknown station type ' + type);
}

export function stationKind(level: LevelStations, index: number) {
  return typeFor(layoutFor(level), level.stations[index].id);
}

export function stationType(level: LevelStations, index: number) {
  return stationArt[stationKind(level, index)];
}

const harborNames = new Map<string, Message>([
  [fleetPaints.Coral, 'Coral Harbor'], [fleetPaints.Saffron, 'Yellow Harbor'],
  [fleetPaints.Azure, 'Blue Harbor'], [fleetPaints.Jade, 'Green Harbor'],
  [fleetPaints.Plum, 'Purple Harbor'], [fleetPaints.Poppy, 'Red Harbor'],
  [fleetPaints.Lagoon, 'Turquoise Harbor'], [fleetPaints.Marigold, 'Orange Harbor'],
  [fleetPaints.Fern, 'Olive Harbor'], [fleetPaints.Indigo, 'Indigo Harbor'],
]);

function harborPaint(layout: Placement | undefined, id: string) {
  const binding = layout?.stations[id];
  if (binding?.model === 'rescue-boat') return (binding.paint ?? fleetPaints.Coral).toLowerCase();
}

export function stationColor(level: LevelStations, index: number) {
  const layout = layoutFor(level), id = level.stations[index].id;
  const paint = harborPaint(layout, id);
  if (paint) return parseInt(paint.slice(1), 16);
  const art = stationArt[typeFor(layout, id)];
  return stationColors[art?.palette ?? index % stationColors.length];
}

export function stationName(level: LevelStations, index: number) {
  const layout = layoutFor(level), id = level.stations[index].id;
  const paint = harborPaint(layout, id);
  const name = paint ? harborNames.get(paint) : stationArt[typeFor(layout, id)]?.name;
  if (name && level.translateStationName) return level.translateStationName(name);
  return name ? t(name) : t('Station {letter}', { letter: String.fromCharCode(65 + index) });
}

export function stationQuestIcon(level: LevelStations, index: number) {
  const custom = level.stationIcon?.(index);
  if (custom) return { icon: custom, tint: 0xffffff };
  const type = stationType(level, index);
  return type ? { icon: type.questIcon, tint: 0xffffff } : { icon: 'quest-station-disc', tint: stationColors[index % stationColors.length] };
}

const tread = (2 * subway.halfLength - subway.rim) / subway.steps;

/** Top of the actual tread under local Z. The plaza meets the first riser at -halfLength. */
export function subwayFloor(z: number) {
  const index = Math.floor((z + subway.halfLength) / tread);
  return -Math.min(subway.steps, Math.max(0, index + 1)) * subway.rise;
}

export const subwayTread = tread;

// The full-size walker follows one incline between the deepest spawn and the level plaza.
const walkSlope = -subwayFloor(subway.spawnZ) / (subway.spawnZ + subway.halfLength);
export const subwayWalkRisePerTread = walkSlope * tread;

export function subwayWalkHeight(z: number) {
  return -Math.max(0, z + subway.halfLength) * walkSlope;
}

/** Step off the skid, cross the pad at its actual height, then step down over its bevel. */
class HelipadExitPath extends CubicBezierCurve3 {
  constructor(private readonly center: { x: number; z: number }) { super(); }

  override getPoint(t: number, target?: Vector3) {
    const point = super.getPoint(t, target);
    const radius = Math.hypot(point.x - this.center.x, point.z - this.center.z);
    point.y = helipad.cabinFloor * (1 - MathUtils.smoothstep(t, 0, .33))
      + helipad.height * (1 - MathUtils.smoothstep(radius, helipad.radius - .05, helipad.radius + .16));
    return point;
  }
}

export type BoardingPath = CubicBezierCurve3 & { readonly duration?: number };

class LocalCoachExitPath extends CubicBezierCurve3 {
  readonly duration = 1.9;

  override getPoint(t: number, target?: Vector3) {
    const point = super.getPoint(t, target);
    const outward = Math.hypot(this.v1.x-this.v0.x, this.v1.z-this.v0.z);
    if (!outward) return point;
    const distance = ((point.x-this.v0.x)*(this.v1.x-this.v0.x)
      + (point.z-this.v0.z)*(this.v1.z-this.v0.z)) / outward;
    const descent = this.v0.y > localTrain.deckY ? 1.1 : .19;
    point.y = (this.v0.y-localTrain.platformHeight)*(1-MathUtils.smoothstep(distance,0,descent))
      + localTrain.platformHeight*(1-MathUtils.smoothstep(distance,1.10,1.30));
    return point;
  }
}

class ZeppelinExitPath extends CubicBezierCurve3 {
  readonly duration = 1.12;

  override getPoint(t: number, target?: Vector3) {
    const point = super.getPoint(t,target);
    // The first tangent is a unit vector along the ramp, including after a layout rotation.
    const along = (point.x-this.v0.x)*(this.v1.x-this.v0.x) + (point.z-this.v0.z)*(this.v1.z-this.v0.z);
    const remaining = 1-MathUtils.clamp(along/zeppelin.gangwayRun,0,1);
    const landing = 1-MathUtils.smoothstep(along,zeppelin.gangwayRun+.72,zeppelin.gangwayRun+.89);
    point.y = remaining*(zeppelin.floorY-zeppelin.landingHeight) + landing*zeppelin.landingHeight;
    return point;
  }
}

export interface StationExit {
  x: number; z: number;
  /** Unit vector across the top landing. */
  acrossX: number; acrossZ: number;
  width: number;
}

/** All coordinates are relative to the gate. Economy order stays intact when slots are swapped. */
export class StationPlace {
  private readonly managerOffset: { x: number; z: number };
  readonly managerPosition = { x: 0, z: 0 };
  readonly center = { x: 0, z: 0 };
  angle: number;
  right: boolean;
  readonly palette: number;
  readonly exit?: StationExit;
  readonly boardingExits?: { x: number; z: number; paths: BoardingPath[] }[];
  private readonly transfer?: TransferExit;
  private nextDoor = 0;
  private lane = 0;

  nextBoardingPath() {
    const doors = this.boardingExits!;
    // Each rescue vehicle brings a small crew to release the assembled passengers.
    // One in eight comes off the vehicle. The rest leave the covered transfer bay.
    const door = this.transfer ? doors[this.nextDoor === 0 ? 0 : 1] : doors[this.nextDoor];
    const path = door.paths[this.lane];
    this.nextDoor = (this.nextDoor + 1) % (this.transfer ? 8 : doors.length);
    if (this.nextDoor === 0 || this.transfer) this.lane = (this.lane + 5) % door.paths.length;
    return path;
  }

  private localPoint(x: number, z: number, point: { x: number; z: number }) {
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    if (this.type === 'twin-prop' || this.type === 'jumbo') {
      const { scale } = stationArt[this.type];
      x *= scale;
      z *= scale;
    }
    point.x = this.center.x + c * x + s * z;
    point.z = this.center.z - s * x + c * z;
  }
  constructor(readonly index: number, readonly type: StationType, private slot?: Slot, openingYaw = 0,
    readonly appearance?: StationBinding, readonly ground?: HarborGround) {
    const distance = stationFootprintRadius[type] + managerClearanceRadius;
    const heading = MathUtils.degToRad(openingYaw);
    this.managerOffset = { x: distance * Math.sin(heading), z: distance * Math.cos(heading) };
    const aircraft = type === 'twin-prop' ? twinProp : type === 'jumbo' ? jumbo : undefined;
    const art = stationArt[type];
    this.transfer = art && 'transfer' in art ? art.transfer : undefined;
    this.palette = art?.palette ?? index;
    const yaw = slot?.yaw ?? (aircraft ? -31 : type === 'helipad' ? helipad.yaw : type === 'ferry' ? 16 : 0);
    this.angle = Math.atan2(gateAxis.x, gateAxis.z) + yaw * Math.PI / 180;
    this.right = slot ? slot.side > 0 : isRightStation(index);
    const openings = { bus: bus.doorSides.flatMap(() => bus.doorXs), starship: [starship.mastX], zeppelin: [zeppelin.doorX], ambulance: [ambulance.rear], ferry: [ferry.gangwayX], train: train.doors, 'local-train': localTrain.doors,
      helipad: [helipad.doorX], 'twin-prop': twinProp.exits, jumbo: jumbo.exits, disc: undefined, subway: undefined }[type];
    this.boardingExits = openings?.map(() => ({ x: 0, z: 0, paths: Array.from({ length: 11 },
      () => type === 'helipad' ? new HelipadExitPath(this.center)
        : type === 'local-train' ? new LocalCoachExitPath()
        : type === 'zeppelin' ? new ZeppelinExitPath() : new CubicBezierCurve3()) }));
    if (this.transfer) this.boardingExits!.push({
      x: 0, z: 0, paths: Array.from({ length: 11 }, () => new CubicBezierCurve3()),
    });
    if (type === 'subway') this.exit = { x: 0, z: 0, acrossX: Math.cos(this.angle),
      acrossZ: -Math.sin(this.angle), width: 2*(subway.halfWidth-subway.rim-.22) };
  }

  setSlot(slot: Slot) {
    this.slot = slot;
    this.angle = Math.atan2(gateAxis.x, gateAxis.z) + slot.yaw * Math.PI / 180;
    this.right = slot.side > 0;
    if (this.exit) {
      this.exit.acrossX = Math.cos(this.angle);
      this.exit.acrossZ = -Math.sin(this.angle);
    }
  }

  place(radius: number) {
    const { slot, center, exit, angle } = this;
    if (this.ground) this.ground.radius = radius;
    if (slot) {
      center.x = gateAxis.x * (radius + slot.depth) + gateAxis.z * slot.side;
      center.z = gateAxis.z * (radius + slot.depth) - gateAxis.x * slot.side;
    } else stationCenter(this.index, radius, center);
    // Directly below the station in the opening view. The figure stays on this pavement when the camera turns.
    this.managerPosition.x = center.x + this.managerOffset.x;
    this.managerPosition.z = center.z + this.managerOffset.z;
    const spot = this.appearance?.managerSpot;
    if (spot) this.localPoint(spot.x, spot.z, this.managerPosition);
    if (this.appearance?.model === 'rescue-boat') this.localPoint(-.95,-2.45,this.managerPosition);
    if (exit) {
      exit.x = center.x + Math.sin(angle) * subway.spawnZ;
      exit.z = center.z + Math.cos(angle) * subway.spawnZ;
    }
    if (this.type === 'twin-prop' || this.type === 'jumbo') {
      const plane = stationArt[this.type];
      for (const [i, outlet] of plane.exits.entries()) {
        const door = this.boardingExits![i], { doorX, halfWidth, sill } = outlet;
        const towardNose = Math.sign(doorX);
        this.localPoint(doorX, halfWidth, door);
        for (const [lane, path] of door.paths.entries()) {
          const spread = lane / (door.paths.length - 1) - .5;
          const x = doorX + spread * (plane.doorWidth - .12);
          this.localPoint(x, halfWidth, path.v0);
          this.localPoint(x, halfWidth + plane.stairRun * .83, path.v1);
          this.localPoint(x + towardNose * .08, halfWidth + plane.stairRun + .52, path.v2);
          // Each stair truck clears its own end of the plane, away from the wings.
          this.localPoint(towardNose * (plane.length / 2 + .55) + spread * 1.40, 1.56 + spread * 1.45, path.v3);
          path.v0.y = sill * plane.scale;
          path.v1.y = path.v0.y * .12;
        }
      }
    } else if (this.type === 'starship') {
      const lift=this.boardingExits![0];
      this.localPoint(starship.mastX,.63,lift);
      for(const [lane,path] of lift.paths.entries()){
        const spread=lane/(lift.paths.length-1)-.5;
        this.localPoint(starship.mastX+spread*.38,.63,path.v0);
        this.localPoint(starship.mastX+spread*.38,1.52,path.v1);
        this.localPoint(starship.mastX-1.73+spread*.55,1.50,path.v2);
        this.localPoint(starship.mastX-1.50+spread*.82,-.68,path.v3);
        path.v0.y=path.v1.y=.13*starship.heightScale;
      }
    } else if (this.type === 'zeppelin') {
      const door=this.boardingExits![0], z=zeppelin.thresholdZ;
      this.localPoint(zeppelin.doorX,z,door);
      for (const [lane,path] of door.paths.entries()) {
        const spread=lane/(door.paths.length-1)-.5, x=zeppelin.doorX+spread*.23;
        this.localPoint(x,z,path.v0);
        this.localPoint(x,z+1,path.v1);
        this.localPoint(x,z+zeppelin.gangwayRun+.45,path.v2);
        this.localPoint(x+spread*.52,z+zeppelin.gangwayRun+1.11,path.v3);
        path.v0.y=zeppelin.floorY;
      }
    } else if (this.type === 'local-train') {
      for (const [i, x] of localTrain.doors.entries()) {
        const door = this.boardingExits![i];
        this.localPoint(x, .58, door);
        for (const [lane, path] of door.paths.entries()) {
          const spread = lane / (door.paths.length - 1) - .5;
          const start = x + spread * (localTrain.doorWidth - .18);
          this.localPoint(start, .58, path.v0);
          this.localPoint(start, 2.08, path.v1);
          this.localPoint(x + .60 + spread * .65, 2.39, path.v2);
          this.localPoint(x + .80 + spread * 2.35, 2.77 + spread * .52, path.v3);
          path.v0.y = this.appearance?.deckHeight ?? localTrain.deckY;
          path.v1.y = path.v2.y = localTrain.platformHeight;
        }
      }
    } else if (this.type === 'ambulance') {
      const door = this.boardingExits![0];
      this.localPoint(ambulance.rear, 0, door);
      for (const [lane, path] of door.paths.entries()) {
        const spread = lane / (door.paths.length - 1) - .5;
        this.localPoint(ambulance.rear + .06, spread * .57, path.v0);
        this.localPoint(ambulance.rear + .54, spread * .60, path.v1);
        this.localPoint(ambulance.rear + 1.08, spread * .95, path.v2);
        this.localPoint(ambulance.rear + 1.43, spread * 2.1 - .18, path.v3);
        path.v0.y = .36;
        path.v1.y = path.v2.y = .13;
      }
    } else if (this.type === 'ferry') {
      const gangway = this.boardingExits![0], x = ferry.parkedX + ferry.gangwayX;
      this.localPoint(x, ferry.hingeZ, gangway);
      for (const [lane, path] of gangway.paths.entries()) {
        const offset = lane / (gangway.paths.length - 1) - .5;
        const start = x + offset * (ferry.plankWidth - .24);
        this.localPoint(start, ferry.hingeZ, path.v0);
        this.localPoint(start, -.95, path.v1);
        this.localPoint(start, -1.67, path.v2);
        this.localPoint(x + offset * 1.65, -2.03, path.v3);
        path.v0.y = ferry.deckY;
        path.v1.y = .37;
        path.v2.y = .25;
      }
    } else if (this.type === 'helipad') {
      const door = this.boardingExits![0];
      this.localPoint(helipad.doorX, helipad.thresholdZ, door);
      for (const [lane, path] of door.paths.entries()) {
        const spread = lane / (door.paths.length - 1) - .5;
        this.localPoint(helipad.doorX + spread * .45, helipad.thresholdZ, path.v0);
        this.localPoint(helipad.doorX + spread * .49, 1.12, path.v1);
        this.localPoint(-1.13 + spread * .87, 1.42 + spread * .23, path.v2);
        this.localPoint(-helipad.radius - .40, 1.11 + spread * 1.22, path.v3);
        path.v0.y = helipad.height + helipad.cabinFloor;
        path.v1.y = path.v2.y = helipad.height;
      }
    } else if (this.type === 'train') {
      for (const [i, x] of train.doors.entries()) {
        const door = this.boardingExits![i];
        this.localPoint(x, train.halfWidth, door);
        for (const [lane, path] of door.paths.entries()) {
          const spread = lane / (door.paths.length - 1) - .5;
          this.localPoint(x + spread * .55, train.halfWidth, path.v0);
          this.localPoint(x + spread * .65, 1.42, path.v1);
          this.localPoint(x + spread * 1.40, 1.98, path.v2);
          this.localPoint(x + spread * 2 + .25, 2.39 + spread * .42, path.v3);
          path.v0.y = path.v1.y = train.deckY;
        }
      }
    } else if (this.type === 'bus' && this.boardingExits) {
      for (const [i, door] of this.boardingExits.entries()) {
        const doorX = bus.doorXs[i % bus.doorXs.length], face = bus.doorSides[Math.floor(i / bus.doorXs.length)];
        const x = bus.parkedX + doorX, sill = face * (bus.halfTrack - .04);
        this.localPoint(x, sill, door);
        const side = Math.sign(doorX);
        for (const [lane, path] of door.paths.entries()) {
          const spread = lane / (door.paths.length - 1);
          const across = (spread - .5) * (bus.doorWidth - .48);
          this.localPoint(x + across, sill, path.v0);
          if (face < 0) {
            // The wheel-facing doors open straight onto the plaza.
            this.localPoint(x + across * 1.35, -1.04, path.v1);
            this.localPoint(x + across * 1.85, -1.46, path.v2);
            this.localPoint(x + across * 2.35, -1.92, path.v3);
            continue;
          }
          const end = bus.parkedX + side * (bus.length / 2 + .53 + spread * 1.35);
          // Step out through the opening, then sweep around this end of the body.
          // Different radii keep the passengers spread when normal gate steering takes over.
          this.localPoint(x + (spread - .5) * (bus.doorWidth - .48) + side * .06, 1.47 + .56 * spread, path.v1);
          this.localPoint(end + side * .14, 1.70 + .64 * spread, path.v2);
          this.localPoint(end, -.70 - .55 * spread, path.v3);
        }
      }
    }
    if (this.transfer) {
      const { x, z } = this.transfer;
      const door = this.boardingExits![1];
      this.localPoint(x, z, door);
      for (const [lane, path] of door.paths.entries()) {
        const spread = lane / (door.paths.length - 1) - .5;
        this.localPoint(x - .30, z + spread * .92, path.v0);
        this.localPoint(x + .28, z + spread * 1.05, path.v1);
        this.localPoint(x + .90, z + spread * 1.74, path.v2);
        this.localPoint(x + 1.63, z + spread * 2.82, path.v3);
        path.v0.y = .05 * (this.type === 'twin-prop' ? twinProp.scale : 1);
      }
    }
    return Math.hypot(center.x, center.z) + (exit ? Math.hypot(subway.halfWidth, subway.halfLength) : outerRadius);
  }

  hit(x: number, z: number, minRadius: number) {
    const dx = x - this.center.x, dz = z - this.center.z;
    const mark = this.appearance?.landmark;
    if (mark?.footprintRadius) {
      const c = Math.cos(this.angle), s = Math.sin(this.angle);
      const lx = dx*c - dz*s - mark.x, lz = dx*s + dz*c - mark.z;
      if (lx*lx + lz*lz <= (mark.footprintRadius + minRadius) ** 2) return true;
    }
    if (this.transfer) {
      const scale = this.type === 'twin-prop' ? twinProp.scale : 1, c = Math.cos(this.angle), s = Math.sin(this.angle);
      const x = (dx*c - dz*s)/scale, z = (dx*s + dz*c)/scale;
      if (Math.abs(x - this.transfer.x + .59) <= .73 + minRadius/scale && Math.abs(z - this.transfer.z) <= .71 + minRadius/scale) return true;
    }
    if (this.type === 'twin-prop' || this.type === 'jumbo') {
      const plane = stationArt[this.type], c = Math.cos(this.angle), s = Math.sin(this.angle);
      const lx = (dx*c-dz*s)/plane.scale, x = Math.abs(lx), z = Math.abs((dx*s+dz*c)/plane.scale);
      minRadius /= plane.scale;
      return (x <= plane.length / 2 + minRadius && z <= plane.halfWidth + minRadius)
        || (x <= plane.length * .21 + minRadius && z <= plane.span / 2 + minRadius)
        || (plane.exits.some(exit => Math.abs(lx - exit.doorX) <= .54 + minRadius && z <= exit.halfWidth + plane.stairRun + minRadius));
    }
    if (this.type === 'train') {
      const c = Math.cos(this.angle), s = Math.sin(this.angle);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      return lx >= train.portalX - 1.05 - minRadius && lx <= train.noseX + minRadius
        && lz >= -.91 - minRadius && lz <= 1.38 + minRadius;
    }
    if (this.type === 'ferry') {
      const c = Math.cos(this.angle), s = Math.sin(this.angle);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (this.appearance?.model === 'rescue-boat') {
        const across = Math.abs(lx - ferry.parkedX - ferry.gangwayX);
        return (across <= .77 + minRadius && lz >= -.49 - minRadius && lz <= 2.30 + minRadius)
          || (across <= .66 + minRadius && lz >= -2.15 - minRadius && lz <= -.46 + minRadius);
      }
      return lx >= -1.58 - minRadius && lx <= 1.8 + minRadius && lz >= -1.76 - minRadius && lz <= .56 + minRadius;
    }
    if (this.type === 'starship') {
      const c=Math.cos(this.angle),s=Math.sin(this.angle),lx=dx*c-dz*s,lz=dx*s+dz*c;
      return lx>=starship.mastX-.55-minRadius && lx<=starship.shipX+.73+minRadius
        && lz>=-.75-minRadius && lz<=1.16+minRadius;
    }
    if (this.type === 'zeppelin') {
      const c=Math.cos(this.angle), s=Math.sin(this.angle);
      const lx=dx*c-dz*s, lz=dx*s+dz*c;
      return (lx>=-3.61-minRadius && lx<=zeppelin.mastX+.25+minRadius && Math.abs(lz)<=1.18+minRadius)
        || (Math.abs(lx-zeppelin.doorX)<=.45+minRadius && lz>=0 && lz<=zeppelin.landingZ+.57+minRadius);
    }
    if (this.type === 'local-train') {
      const c = Math.cos(this.angle), s = Math.sin(this.angle);
      const lx = dx*c - dz*s, lz = dx*s + dz*c;
      return lx >= -5.1-minRadius && lx <= localTrain.bufferX+.26+minRadius
        && lz >= -.62-minRadius && lz <= (lx <= localTrain.platformEnd ? 1.74 : .72)+minRadius;
    }
    if (this.type === 'ambulance') {
      const c = Math.cos(this.angle), s = Math.sin(this.angle);
      const lx = dx*c - dz*s, lz = dx*s + dz*c;
      return lx >= -1.7-minRadius && lx <= ambulance.rear+1.13+minRadius
        && lz >= -1.05-minRadius && lz <= .76+minRadius;
    }
    if (this.type === 'bus') {
      const c = Math.cos(this.angle), s = Math.sin(this.angle);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      return lx >= bus.parkedX - bus.length / 2 - minRadius && lx <= 1.58 + minRadius
        && lz >= -bus.halfTrack - minRadius && lz <= 2.05 + minRadius;
    }
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    if (this.type === 'helipad') {
      return Math.hypot(dx, dz) <= helipad.radius + minRadius;
    }
    if (!this.exit) return dx * dx + dz * dz <= minRadius * minRadius;
    return Math.abs(dx * c - dz * s) <= Math.max(minRadius, subway.halfWidth)
      && Math.abs(dx * s + dz * c) <= Math.max(minRadius, subway.halfLength);
  }
}

export function stationLayout(level: LevelStations, layout: Placement | undefined = layoutFor(level)) {
  const used = new Set<number>();
  const ground = layout?.terrain && new HarborGround(layout.terrain);
  const places = level.stations.map(({ id }, index) => {
    if (!layout) return new StationPlace(index, typeFor(layout, id));
    const b = layout.stations[id], slot = b && layout.slots[b.slot];
    if (!slot || !Number.isInteger(b.slot) || used.has(b.slot) || ![slot.side, slot.depth, slot.yaw].every(Number.isFinite)
      || slot.depth <= 0 || !isStationType(b.type)) {
      throw new Error('Invalid station layout for ' + level.id + '/' + id);
    }
    used.add(b.slot);
    return new StationPlace(index, b.type, slot, layout.openingView?.yaw, b, ground);
  });
  if (layout) {
    const bindings = layout.stations;
    if (Object.keys(bindings).some(id => !level.stations.some(station => station.id === id))) {
      throw new Error('Unknown station in layout ' + level.id);
    }
  }
  return { places, openingView: layout?.openingView };
}
