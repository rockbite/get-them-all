import type { Container, FederatedPointerEvent } from 'pixi.js';

/** Leaving the game is a release, never a drag that can resume on re-entry. */
export function trackConsoleDrag(start: FederatedPointerEvent, change: (event: FederatedPointerEvent) => void,
  complete: () => void, boundary?: Container) {
  const pointer = start.pointerId, bus = start.manager.dispatch;
  // Pixi skips pointerleave listeners on passive ancestors, including the renderer stage.
  const area = boundary ?? start.composedPath().find(target => target.isInteractive())!;
  let active = true;
  const detach = () => {
    if (!active) return;
    active = false;
    bus.off('pointermove', move).off('pointerup', end).off('pointerupoutside', end).off('pointercancel', end);
    area.off('pointerleave', leave);
    window.removeEventListener('blur', detach);
  };
  const held = (event: FederatedPointerEvent) => event.pointerType === 'touch' || !!(event.buttons & 1);
  const move = (event: FederatedPointerEvent) => {
    if (!active || event.pointerId !== pointer) return;
    // The release can happen outside the app or while it loses focus.
    if (!held(event)) { detach(); return; }
    change(event);
  };
  const end = (event: FederatedPointerEvent) => {
    if (!active || event.pointerId !== pointer || event.type !== 'pointercancel' && event.button !== 0) return;
    detach(); if (event.type !== 'pointercancel') complete();
  };
  const leave = (event: FederatedPointerEvent) => {
    if (!active || event.pointerId !== pointer) return;
    // Commit the final clamped edge position, then forget the pressed state.
    if (held(event)) change(event);
    detach(); complete();
  };
  bus.on('pointermove', move).on('pointerup', end).on('pointerupoutside', end).on('pointercancel', end);
  area.on('pointerleave', leave);
  window.addEventListener('blur', detach);
  move(start);
  return detach;
}
