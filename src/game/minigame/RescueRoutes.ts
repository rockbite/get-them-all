import type { RescueLayout, RescueWheelLayout } from './RescueLayout';

/** A one-way outlet, shared by every passenger and shown by floor arrows. */
export interface RescueOutlet {
  port: number;
  /** -1 is the exit corridor. */
  room: number;
}

/** Geometry alone chooses an outlet. Neither character type nor entry history affects it. */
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
  return wheel.outlets ? wheel.outlets.some(outlet => outlet.room === -1) : wheel.nextRoom === -1;
}
