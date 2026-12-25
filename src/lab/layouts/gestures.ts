import { Vector2 } from 'three/webgpu';
import type { World } from '../../game/World';
import { gateAxis } from '../../game/gate/GateContact';
import type { Slot } from '../../game/stations/StationLayout';

export function attachLayoutGestures(canvas: HTMLCanvasElement, world: World,
  select: (index: number) => Slot, edit: (slot: Slot) => void) {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const point = new Vector2();
  let drag: { id: number; x: number; y: number; slot?: Slot } | undefined;
  canvas.addEventListener('pointerdown', e => {
    if (drag || !e.isPrimary || e.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    point.set((e.clientX - rect.left) / rect.width - .5, (e.clientY - rect.top) / rect.height - .5);
    const index = world.stationAt(point, 0);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, slot: index === undefined ? undefined : { ...select(index) } };
    canvas.setPointerCapture(e.pointerId);
  }, options);
  function move(e: PointerEvent) {
    if (drag?.id !== e.pointerId || (drag.x === e.clientX && drag.y === e.clientY)) return;
    const rect = canvas.getBoundingClientRect();
    point.set((e.clientX - drag.x) / rect.width, (e.clientY - drag.y) / rect.height);
    if (drag.slot) {
      const delta = world.screenToGroundOffset(point);
      const depth = drag.slot.depth + delta.x * gateAxis.x + delta.y * gateAxis.z;
      const side = drag.slot.side + delta.x * gateAxis.z - delta.y * gateAxis.x;
      edit({ ...drag.slot, depth: Math.max(.01, +depth.toFixed(3)), side: +side.toFixed(3) });
    } else {
      world.panCamera(point);
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
  }
  canvas.addEventListener('pointermove', move, options);
  canvas.addEventListener('pointerup', e => {
    move(e);
    if (drag?.id === e.pointerId) drag = undefined;
  }, options);
  for (const type of ['lostpointercapture', 'pointercancel'] as const) {
    canvas.addEventListener(type, e => { if (e.pointerId === drag?.id) drag = undefined; }, options);
  }
  canvas.addEventListener('wheel', e => e.preventDefault(), { ...options, passive: false });
  return () => listeners.abort();
}
