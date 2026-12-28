import type { RescueGroup } from './RescueGroups';
import type { RescueLayout, RescueWheelLayout } from './RescueLayout';

/** A one-way outlet, shared by every passenger and shown by floor arrows. */
export interface RescueOutlet {
  port: number;
  /** -1 is the main exit corridor; -2, -3… are the level's extra exits in order. */
  room: number;
}

/** Geometry alone chooses an outlet. Entry history never affects it. */
export function rescueDeparturePort(wheel: RescueWheelLayout, angle: number) {
  let port = -1, nearest = Infinity;
  for (const outlet of wheel.outlets!) {
    const delta = outlet.port * Math.PI / 2 - angle;
    const distance = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
    if (distance < nearest) { nearest = distance; port = outlet.port; }
  }
  return port;
}

export function rescueRoomMouths(layout: RescueLayout, room: number) {
  const source = layout.rooms[room];
  const mouths = [{ wheel: source.wheel, port: source.port }];
  layout.wheels.forEach((wheel, index) => {
    const add = (port: number) => {
      if (!mouths.some(mouth => mouth.wheel === index && mouth.port === port)) mouths.push({ wheel: index, port });
    };
    if (wheel.outlets) {
      for (const outlet of wheel.outlets) if (outlet.room === room) add(outlet.port);
    } else if (wheel.nextRoom === room) add(2);
  });
  return mouths;
}

export function rescueExitWheel(wheel: RescueWheelLayout) {
  return wheel.outlets ? wheel.outlets.some(outlet => outlet.room < 0) : wheel.nextRoom === -1;
}

export interface RescueExit { room: number; center: readonly number[]; group?: RescueGroup }

/** The main exit first, then the level's extra exits; `room` is the outlet code that leads there. */
export function rescueExits(layout: RescueLayout): RescueExit[] {
  return [{ room: -1, center: layout.exit },
    ...(layout.exits ?? []).map((exit, i) => ({ room: -2 - i, center: exit.center, group: exit.group }))];
}

export function rescueExitFor(layout: RescueLayout, room: number): RescueExit | undefined {
  return rescueExits(layout).find(exit => exit.room === room);
}

/** Each door that opens onto an exit corridor. */
export function rescueExitDoors(layout: RescueLayout) {
  return layout.wheels.flatMap((wheel, index) => wheel.outlets
    ? wheel.outlets.flatMap(outlet => outlet.room < 0 ? [{ wheel: index, exit: rescueExitFor(layout, outlet.room)! }] : [])
    : wheel.nextRoom === -1 ? [{ wheel: index, exit: rescueExits(layout)[0] }] : []);
}

export function rescueExitAccepts(layout: RescueLayout, exit: RescueExit, group: RescueGroup) {
  return exit.group ? exit.group === group : !layout.exits?.some(other => other.group === group);
}

/** With several exits, people only step out where their own exit can still be reached, so nobody can be stranded.
 * Zombies follow every arrow. Levels with a single exit keep one rule for everybody. */
export function rescueAdmission(layout: RescueLayout) {
  const known = new Map<string, boolean>();
  const reaches = (room: number, group: RescueGroup, seen: Set<number>): boolean => {
    if (room < 0) return rescueExitAccepts(layout, rescueExitFor(layout, room)!, group);
    if (seen.has(room)) return false;
    seen.add(room);
    return layout.wheels[layout.rooms[room].wheel].outlets!.some(outlet => reaches(outlet.room, group, seen));
  };
  return (wheel: number, port: number, group: RescueGroup) => {
    if (!layout.exits) return true;
    const key = `${wheel}:${port}:${group}`;
    let admitted = known.get(key);
    if (admitted === undefined) {
      const outlet = layout.wheels[wheel].outlets!.find(route => route.port === port);
      known.set(key, admitted = !!outlet && reaches(outlet.room, group, new Set()));
    }
    return admitted;
  };
}
