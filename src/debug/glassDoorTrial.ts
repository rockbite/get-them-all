import type { RescueLayout } from '../game/minigame/RescueLayout';

const mouth = Math.cos(.4) * 2.5, half = Math.sin(.4) * 2.5;

/** A development board for the glass door. It is not a level: it saves nothing and pays no gems. */
export const glassDoorTrial: RescueLayout = {
  id: 99, bounds: [-3.4, -17, 3.4, 7.8],
  wheels: [
    { center: [0, -10], radius: 2.5, ports: [0, 2], nextRoom: 1, outlets: [{ port: 2, room: 1 }] },
    { center: [0, 0], radius: 2.5, ports: [0, 2], nextRoom: -1, outlets: [{ port: 2, room: -1 }] },
  ],
  rooms: [
    { kind: 'people', floor: [[-1.3, -16.5, 1.3, -10 - mouth]], wheel: 0, port: 0, spawn: [0, -14], count: 4, columns: 2, wheelCount: 4 },
    { kind: 'holding', floor: [[-half, -10 + mouth, half, -mouth]], wheel: 1, port: 0, spawn: [0, -5], count: 0, columns: 2,
      glassDoor: { distance: 4.6 } },
  ],
  wheelPassengers: [{ wheel: 0, pocket: 1, kind: 'zombies', count: 4 }, { wheel: 0, pocket: 3, kind: 'zombies', count: 4 }],
  exit: [0, 5.5], safeRadius: 1.7, capacity: 4, walkSpeed: 3.6, maxAngularSpeed: 2.25, rewardPerSurvivor: '1',
};
