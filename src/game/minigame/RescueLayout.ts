import catalog from '../data/minigames.json';
import { BigNumber } from '../../game-data/BigNumber';
import { rescueExitWheel, rescueRoomMouths, type RescueOutlet } from './RescueRoutes';
import { maxRescueDriveDelay } from './RescueDelayedDrive';

export interface RescueWheelLayout {
  center: readonly number[];
  radius: number;
  ports: readonly number[];
  /** South mouth destination; -1 is the rescue exit. */
  nextRoom: number;
  /** Authored crossing puzzles can use other mouths and revisit passages. */
  outlets?: readonly RescueOutlet[];
  /** Authored starting orientation in radians; omitted doors begin at zero. */
  initialAngle?: number;
}
export interface RescueRoomLayout {
  kind: 'people' | 'zombies' | 'holding';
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
}
export interface RescueDelayedDriveLayout { driver: number; follower: number; delay: number; }
export interface RescueCrankDecoyLayout {
  commitSeconds: number;
  spawns: readonly { room: number; spawn: readonly number[]; count: number }[];
}
export interface RescueLayout {
  id: number;
  bounds: readonly number[];
  wheels: readonly RescueWheelLayout[];
  /** Disjoint 1:1 transmissions: turning either door counter-rotates its partner. */
  counterRotationPairs?: readonly (readonly [number, number])[];
  /** Driver motion reaches its noninteractive follower in the opposite direction after this many seconds. */
  delayedDrives?: readonly RescueDelayedDriveLayout[];
  rooms: readonly RescueRoomLayout[];
  /** Passengers already inside a door, including compartments with no adjoining corridor. */
  wheelPassengers?: readonly { wheel: number; pocket: number; kind: 'people' | 'zombies'; count: number }[];
  /** Visible pursuers wait until a survivor enters their shared room, then approach its receiving door. */
  roomThreats?: readonly { room: number; spawn: readonly number[]; count: number }[];
  /** Corridor zombies follow audible adjacent wheels for a committed interval. */
  crankDecoy?: RescueCrankDecoyLayout;
  exit: readonly number[];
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
/** Reserve reward effects once for the largest authored crowd, including people in holding rooms. */
export const rescueSurvivorCapacity = Math.max(...rescueLayouts.map(rescueSurvivorCount));

export function rescueLayout(id = 1) {
  const layout = rescueLayouts.find(level => level.id === id);
  if (!layout) throw Error(`Unknown rescue puzzle: ${id}`);
  return layout;
}

/** The invitation advertises the reward for every survivor, including holding rooms. */
export function rescueMaximumReward(layout: RescueLayout) {
  return new BigNumber(layout.rewardPerSurvivor).mul(new BigNumber().set(rescueSurvivorCount(layout)));
}

export function validateRescueLayout(d: RescueLayout) {
  const point = (v: readonly number[], size: number) => v.length === size && v.every(Number.isFinite);
  const rect = (v: readonly number[]) => point(v, 4) && v[0] < v[2] && v[1] < v[3];
  const roomIndex = (i: number) => Number.isInteger(i) && i >= 0 && i < d.rooms.length;
  if (!Number.isInteger(d.id) || d.id < 1 || !rect(d.bounds) || !point(d.exit, 2)
    || d.wheels.length < 1 || d.rooms.length < 1 || d.capacity !== 4
    || d.wheels.some(w => !point(w.center, 2) || !Number.isFinite(w.radius) || w.radius < 2
      || w.initialAngle !== undefined && !Number.isFinite(w.initialAngle)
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
    || d.roomThreats?.some(group => !roomIndex(group.room) || d.rooms[group.room].kind !== 'holding'
      || !d.wheels[d.rooms[group.room].wheel].outlets || !point(group.spawn, 2)
      || !Number.isInteger(group.count) || group.count < 1 || group.count > d.capacity
      || !d.rooms[group.room].floor.some(r => group.spawn[0] >= r[0] && group.spawn[0] <= r[2]
        && group.spawn[1] >= r[1] && group.spawn[1] <= r[3]))
    || rescueSurvivorCount(d) < 1
    || !d.wheels.some(rescueExitWheel)
    || ![d.safeRadius, d.walkSpeed].every(n => Number.isFinite(n) && n > 0)
    || d.maxAngularSpeed !== undefined && (!Number.isFinite(d.maxAngularSpeed) || d.maxAngularSpeed <= 0)
    || !/^\d+(\.\d+)?$/.test(d.rewardPerSurvivor)) throw Error('Invalid revolving rescue layout');
  const coupled = new Set<number>();
  if (d.counterRotationPairs !== undefined) {
    if (!Array.isArray(d.counterRotationPairs)) throw Error('Invalid rescue counter-rotation pairs');
    for (const pair of d.counterRotationPairs) {
      if (!Array.isArray(pair) || pair.length !== 2) throw Error('Invalid rescue counter-rotation pair');
      for (const wheel of pair) {
        if (!Number.isInteger(wheel) || wheel < 0 || wheel >= d.wheels.length || coupled.has(wheel))
          throw Error('Counter-rotation pairs require distinct, unused rescue wheels');
        coupled.add(wheel);
      }
    }
  }
  if (d.delayedDrives !== undefined) {
    if (!Array.isArray(d.delayedDrives)) throw Error('Invalid rescue delayed drives');
    for (const link of d.delayedDrives) {
      if (!link || typeof link !== 'object' || Array.isArray(link)
        || Object.keys(link).some(key => !['driver', 'follower', 'delay'].includes(key))
        || !Number.isFinite(link.delay) || link.delay <= 0 || link.delay > maxRescueDriveDelay)
        throw Error('Invalid rescue delayed drive');
      for (const wheel of [link.driver, link.follower]) {
        if (!Number.isInteger(wheel) || wheel < 0 || wheel >= d.wheels.length || coupled.has(wheel))
          throw Error('Delayed drives require distinct, unused rescue wheels');
        coupled.add(wheel);
      }
    }
  }
  if (d.crankDecoy !== undefined) {
    const decoy = d.crankDecoy;
    if (!decoy || typeof decoy !== 'object' || Array.isArray(decoy)
      || Object.keys(decoy).some(key => key !== 'commitSeconds' && key !== 'spawns')
      || !Number.isFinite(decoy.commitSeconds) || decoy.commitSeconds <= 0
      || !Array.isArray(decoy.spawns) || d.wheels.some(wheel => !wheel.outlets))
      throw Error('Invalid rescue crank decoy');
    for (const group of decoy.spawns) {
      if (!group || typeof group !== 'object' || Array.isArray(group)
        || Object.keys(group).some(key => key !== 'room' && key !== 'spawn' && key !== 'count')
        || !roomIndex(group.room) || d.rooms[group.room].kind !== 'holding'
        || !Array.isArray(group.spawn) || !point(group.spawn, 2)
        || !Number.isInteger(group.count) || group.count < 1 || group.count > d.capacity)
        throw Error('Invalid rescue decoy spawn');
      const columns = Math.min(2, group.count), rows = Math.ceil(group.count / columns);
      for (let index = 0; index < group.count; index++) {
        const x = group.spawn[0] + (index % columns - (columns - 1) / 2) * .72;
        const z = group.spawn[1] + (Math.floor(index / columns) - (rows - 1) / 2) * .75;
        if (!d.rooms[group.room].floor.some(box => x >= box[0] + .24 && x <= box[2] - .24
          && z >= box[1] + .24 && z <= box[3] - .24)) throw Error('Decoy spawn must fit inside its room');
      }
    }
  }
  for (let i = 0; i < d.wheels.length; i++) {
    const wheel = d.wheels[i];
    if (wheel.outlets) {
      if (!wheel.outlets.length || new Set(wheel.outlets.map(outlet => outlet.port)).size !== wheel.outlets.length)
        throw Error('Invalid rescue outlets');
      for (const outlet of wheel.outlets) {
        if (Object.keys(outlet).some(key => key !== 'port' && key !== 'room')) throw Error('Unknown rescue outlet field');
        if (!wheel.ports.includes(outlet.port) || outlet.room !== -1 && !roomIndex(outlet.room)
          || outlet.room === -1 && outlet.port !== 2) throw Error('Invalid rescue outlet');
        if (outlet.room !== -1 && d.rooms[outlet.room].wheel === i && d.rooms[outlet.room].port === outlet.port)
          throw Error('Rescue mouth cannot be both an inlet and an outlet');
      }
      for (const port of wheel.ports) {
        const rooms = d.rooms.filter((_, index) => rescueRoomMouths(d, index).some(mouth => mouth.wheel === i && mouth.port === port));
        const exit = wheel.outlets.some(outlet => outlet.port === port && outlet.room === -1);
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
