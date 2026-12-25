import { ENTRY_ANGLE, type GroundPoint } from '../gate/GateContact';

export const terminalScale = (radius: number) => Math.max(1, radius / 5);
// Like the reference drop points, the berth feeds the back of the approaching crowd rather than
// unloading beside the ring, where passengers would have to file round the wall to the mouth.
export const dockDistance = (radius: number) => radius + terminalScale(radius) * 1.9 + .9 * radius;
// The berth sits beside the approach, clear of the mouth, so the crowd can press straight in.
export const dockLane = (radius: number) => 2.55 * terminalScale(radius) + .45 * radius + .5;
const dx = Math.cos(ENTRY_ANGLE), dz = Math.sin(ENTRY_ANGLE);

/** The first quay edge sits next to the public pavement. Arrivals can walk around its end. */
export function keepOnPavement(p: GroundPoint, scale: number, distance: number, lane: number) {
  const along = dx * p.x + dz * p.z - distance, across = dz * p.x - dx * p.z - lane;
  const left = -2.25 * scale - .2, near = -1.02 * scale - .2, far = 1.02 * scale + .2;
  if (across <= left || along <= near || along >= far || across >= 9.7 * scale) return;
  const side = across - left;
  if (side < Math.min(along - near, far - along)) { p.x -= dz * side; p.z += dx * side; }
  else {
    const shift = along - near < far - along ? near - along : far - along;
    p.x += dx * shift; p.z += dz * shift;
  }
}
