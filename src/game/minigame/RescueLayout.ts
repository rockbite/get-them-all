import catalog from '../data/minigames.json';
import { BigNumber } from '../../game-data/BigNumber';
import { rescueGroupNames, type RescueGroup } from './RescueGroups';
import { rescueAdmission, rescueExitFor, rescueExitWheel, rescueRoomMouths, type RescueOutlet } from './RescueRoutes';

export interface RescueWheelLayout {
  center: readonly number[];
  radius: number;
  ports: readonly number[];
  /** South mouth destination; -1 is the rescue exit. */
  nextRoom: number;
  /** Authored crossing puzzles can use other mouths and revisit passages. */
  outlets?: readonly RescueOutlet[];
}
/** A timed barricade between a closed zombie den and this room. */
export interface RescueWoodenDoorLayout {
  /** Seconds from the start of the timers until the planks give way. */
  seconds: number;
  /** Neck between the den and the room; overlaps both by a body width so people can walk through. */
  passage: readonly number[];
  den: readonly number[];
  spawn: readonly number[];
  count: number;
  columns: number;
}
/** An automatic glass door across a straight corridor. Zombies pass; people wait for the player to open it. */
export interface RescueGlassDoorLayout {
  /** From the centre of the revolving door this room leads to. */
  distance: number;
}
/** A further way out, reserved for one group. */
export interface RescueExitLayout { center: readonly number[]; group: RescueGroup }
/** Gems for each red-hat person: `most` at the start, minus `step` every `seconds`, never below `least`. */
export interface RescueVipRewardLayout { most: string; least: string; step: string; seconds: number }
export interface RescueRoomLayout {
  kind: 'people' | 'zombies' | 'holding';
  /** Who waits here; ordinary survivors when absent. */
  group?: RescueGroup;
  /** Union of floor rectangles, shared by walls, navigation and body constraints. */
  floor: readonly (readonly number[])[];
  wheel: number;
  port: number;
  spawn: readonly number[];
  count: number;
  columns: number;
  /** Place the first passengers inside the adjoining compartment at the start. */
  wheelCount?: number;
  /** Interior corner points for a bent passage. */
  corners?: readonly (readonly number[])[];
  woodenDoor?: RescueWoodenDoorLayout;
  glassDoor?: RescueGlassDoorLayout;
}
export interface RescueLayout {
  id: number;
  bounds: readonly number[];
  wheels: readonly RescueWheelLayout[];
  rooms: readonly RescueRoomLayout[];
  /** Passengers already inside a door, including compartments with no adjoining corridor. */
  wheelPassengers?: readonly { wheel: number; pocket: number; kind: 'people' | 'zombies'; count: number; group?: RescueGroup }[];
  exit: readonly number[];
  /** Extra exits; outlets reach the first as room -2, the second as -3 and so on. */
  exits?: readonly RescueExitLayout[];
  vipReward?: RescueVipRewardLayout;
  safeRadius: number;
  capacity: number;
  walkSpeed: number;
  /** Optional authored shaft limit, independent of campaign door upgrades. */
  maxAngularSpeed?: number;
  rewardPerSurvivor: string;
}

export const rescueLayouts = catalog.rescue as readonly RescueLayout[];

export function rescueSurvivorCount(layout: RescueLayout) {
  return layout.rooms.reduce((total, room) => total + (room.kind === 'zombies' ? 0 : room.count), 0)
    + (layout.wheelPassengers ?? []).reduce((total, group) => total + (group.kind === 'people' ? group.count : 0), 0);
}
/** Survivors counted by group, wherever they start. */
export function rescueGroupCount(layout: RescueLayout, accepts: (group: RescueGroup) => boolean) {
  let count = 0;
  for (const room of layout.rooms) if (room.kind !== 'zombies' && accepts(room.group ?? 'survivor')) count += room.count;
  for (const seat of layout.wheelPassengers ?? []) if (seat.kind === 'people' && accepts(seat.group ?? 'survivor')) count += seat.count;
  return count;
}
/** Reserve reward effects once for the largest authored crowd, including people in holding rooms. */
export const rescueSurvivorCapacity = Math.max(...rescueLayouts.map(rescueSurvivorCount));

/** Everything enclosed by the room's outer wall, including a den behind a wooden door. */
export function rescueRoomFloor(room: RescueRoomLayout) {
  return room.woodenDoor ? [...room.floor, room.woodenDoor.passage, room.woodenDoor.den] : room.floor;
}

export function rescueLayout(id = 1) {
  const layout = rescueLayouts.find(level => level.id === id);
  if (!layout) throw Error(`Unknown rescue puzzle: ${id}`);
  return layout;
}

/** The invitation advertises the reward for every survivor, including holding rooms. */
export function rescueMaximumReward(layout: RescueLayout) {
  return rescueReward(layout, layout.vipReward?.most);
}

/** The least a full rescue can pay: every red-hat person was saved after their reward ran down. */
export function rescueMinimumReward(layout: RescueLayout) {
  return rescueReward(layout, layout.vipReward?.least);
}

function rescueReward(layout: RescueLayout, vip = layout.rewardPerSurvivor) {
  const vips = rescueGroupCount(layout, group => group === 'vip');
  return new BigNumber(layout.rewardPerSurvivor).mul(new BigNumber().set(rescueSurvivorCount(layout) - vips))
    .add(new BigNumber(vip).mul(new BigNumber().set(vips)));
}

/** The straight stretch of floor that holds both the glass door and the mouth it leads to. */
export function rescueGlassCorridor(d: RescueLayout, room: RescueRoomLayout) {
  const { center, radius } = d.wheels[room.wheel], angle = room.port * Math.PI / 2;
  const ux = Math.round(Math.sin(angle)), uz = -Math.round(Math.cos(angle));
  const holds = (v: readonly number[], distance: number) => {
    const x = center[0] + ux * distance, z = center[1] + uz * distance;
    return x >= v[0] && x <= v[2] && z >= v[1] && z <= v[3];
  };
  // Clear of the queue at the mouth, with room for a waiting row behind the panes.
  const { distance } = room.glassDoor!;
  return distance >= radius + 1 ? room.floor.find(v => holds(v, radius) && holds(v, distance + 1)) : undefined;
}

export function validateRescueLayout(d: RescueLayout) {
  const point = (v: readonly number[], size: number) => v.length === size && v.every(Number.isFinite);
  const rect = (v: readonly number[]) => point(v, 4) && v[0] < v[2] && v[1] < v[3];
  const roomIndex = (i: number) => Number.isInteger(i) && i >= 0 && i < d.rooms.length;
  if (!Number.isInteger(d.id) || d.id < 1 || !rect(d.bounds) || !point(d.exit, 2)
    || d.wheels.length < 1 || d.rooms.length < 1 || d.capacity !== 4
    || d.wheels.some(w => !point(w.center, 2) || !Number.isFinite(w.radius) || w.radius < 2
      || !w.ports.length || !w.outlets && (!w.ports.includes(0) || !w.ports.includes(2))
      || w.ports.some((p, i) => !Number.isInteger(p) || p < 0 || p > 3 || i > 0 && p <= w.ports[i - 1])
      || !w.outlets && w.nextRoom !== -1 && (!roomIndex(w.nextRoom) || d.rooms[w.nextRoom].kind !== 'holding'))
    || d.rooms.some(r => !['people', 'zombies', 'holding'].includes(r.kind)
      || !Number.isInteger(r.wheel) || !d.wheels[r.wheel]?.ports.includes(r.port)
      || !d.wheels[r.wheel].outlets && r.port === 2
      || !r.floor.length || r.floor.some(v => !rect(v)) || !point(r.spawn, 2)
      || !Number.isInteger(r.count) || r.count < 0 || !Number.isInteger(r.columns) || r.columns < 1
      || r.kind === 'zombies' && !d.wheels[r.wheel].outlets && r.count > d.capacity
      || r.wheelCount !== undefined && (!Number.isInteger(r.wheelCount) || r.wheelCount < 0
        || r.wheelCount > Math.min(r.count, d.capacity)) || r.corners?.some(p => !point(p, 2)))
    || d.wheelPassengers?.some(group => !Number.isInteger(group.wheel) || !d.wheels[group.wheel]?.outlets
      || !Number.isInteger(group.pocket) || group.pocket < 0 || group.pocket > 3
      || !['people', 'zombies'].includes(group.kind) || !Number.isInteger(group.count) || group.count < 1 || group.count > d.capacity)
    || rescueSurvivorCount(d) < 1
    || !d.wheels.some(rescueExitWheel)
    || ![d.safeRadius, d.walkSpeed].every(n => Number.isFinite(n) && n > 0)
    || d.maxAngularSpeed !== undefined && (!Number.isFinite(d.maxAngularSpeed) || d.maxAngularSpeed <= 0)
    || !/^\d+(\.\d+)?$/.test(d.rewardPerSurvivor)) throw Error('Invalid revolving rescue layout');
  for (const room of d.rooms) if (room.glassDoor && (!Number.isFinite(room.glassDoor.distance)
    || !d.wheels[room.wheel].outlets || !rescueGlassCorridor(d, room))) throw Error('Invalid rescue glass door');
  validateGroups(d);
  for (const room of d.rooms) {
    const door = room.woodenDoor;
    if (!door) continue;
    // North doors only: the shared camera faces them, so the planks and countdown stay readable.
    if (room.kind === 'zombies' || !d.wheels[room.wheel].outlets || !rect(door.passage) || !rect(door.den) || !point(door.spawn, 2)
      || !Number.isFinite(door.seconds) || door.seconds <= 0 || !Number.isInteger(door.columns) || door.columns < 1
      || !Number.isInteger(door.count) || door.count < 1 || door.count > d.capacity
      || door.passage[1] >= door.den[3] || !room.floor.some(v => door.passage[3] > v[1] && door.den[3] < v[1]))
      throw Error('Invalid rescue wooden door');
  }
  for (let i = 0; i < d.wheels.length; i++) {
    const wheel = d.wheels[i];
    if (wheel.outlets) {
      if (!wheel.outlets.length || new Set(wheel.outlets.map(outlet => outlet.port)).size !== wheel.outlets.length)
        throw Error('Invalid rescue outlets');
      for (const outlet of wheel.outlets) {
        if (Object.keys(outlet).some(key => key !== 'port' && key !== 'room')) throw Error('Unknown rescue outlet field');
        if (!wheel.ports.includes(outlet.port) || !Number.isInteger(outlet.room) || outlet.room >= 0 && !roomIndex(outlet.room)
          || outlet.room < 0 && (outlet.port !== 2 || !rescueExitFor(d, outlet.room))) throw Error('Invalid rescue outlet');
        if (outlet.room >= 0 && d.rooms[outlet.room].wheel === i && d.rooms[outlet.room].port === outlet.port)
          throw Error('Rescue mouth cannot be both an inlet and an outlet');
      }
      for (const port of wheel.ports) {
        const rooms = d.rooms.filter((_, index) => rescueRoomMouths(d, index).some(mouth => mouth.wheel === i && mouth.port === port));
        const exit = wheel.outlets.some(outlet => outlet.port === port && outlet.room < 0);
        if (rooms.length !== (exit ? 0 : 1)) throw Error('Unconnected rescue mouth');
      }
      continue;
    }
    for (const port of wheel.ports) if (port !== 2
      && d.rooms.filter(r => r.wheel === i && r.port === port).length !== 1) throw Error('Unconnected rescue mouth');
    const seen = new Set<number>();
    let next = i;
    while (next !== -1) {
      if (seen.has(next)) throw Error('Cyclic rescue route');
      seen.add(next);
      const room = d.wheels[next].nextRoom;
      next = room === -1 ? -1 : d.rooms[room].wheel;
    }
  }
  if (d.wheels.some(wheel => wheel.outlets)) {
    if (d.wheels.some(wheel => !wheel.outlets)) throw Error('Mixed rescue route rules');
    for (let i = 0; i < d.rooms.length; i++) if (rescueRoomMouths(d, i).length > 2)
      throw Error('A rescue route choice requires a door, not an unmarked junction');
  }
}

function validateGroups(d: RescueLayout) {
  const invalid = () => Error('Invalid rescue groups or exits');
  const starts = [...d.rooms, ...(d.wheelPassengers ?? [])];
  if (starts.some(({ kind, group }) => group !== undefined && (kind === 'zombies' || !rescueGroupNames.includes(group)))) throw invalid();
  const vip = d.vipReward;
  if (!vip !== !rescueGroupCount(d, group => group === 'vip')) throw invalid();
  if (vip) {
    const amount = /^\d+(\.\d+)?$/;
    if (![vip.most, vip.least, vip.step].every(value => amount.test(value)) || !Number.isFinite(vip.seconds) || vip.seconds <= 0
      || new BigNumber(vip.step).compareTo(BigNumber.ZERO) <= 0
      || new BigNumber(vip.most).compareTo(new BigNumber(vip.least)) < 0) throw invalid();
  }
  if (!d.exits) return;
  if (!d.exits.length || d.wheels.some(wheel => !wheel.outlets)
    || new Set(d.exits.map(exit => exit.group)).size !== d.exits.length
    || d.exits.some((exit, i) => exit.group === 'survivor' || !rescueGroupNames.includes(exit.group)
      || exit.center.length !== 2 || !exit.center.every(Number.isFinite)
      || d.wheels.filter(wheel => wheel.outlets!.some(outlet => outlet.room === -2 - i)).length !== 1)) throw invalid();
  // Nobody may start where no door leads to their own exit.
  const admits = rescueAdmission(d);
  if (starts.some(({ wheel, kind, count, group = 'survivor' }) => kind !== 'zombies' && count > 0
    && !d.wheels[wheel].outlets!.some(outlet => admits(wheel, outlet.port, group)))) throw invalid();
}
