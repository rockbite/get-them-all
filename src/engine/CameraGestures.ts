import { WheelDetents } from './WheelDetents';
import { Vector2 } from 'three/webgpu';
import type { World } from '../game/World';

export function attachCameraGestures(canvas: HTMLCanvasElement, world: World, mode: 'game' | 'lab',
  openBalloonOffer?: (offerUntil: number) => void, stations?: { fieldActionAt?(x: number, y: number): (() => void) | undefined; markerAt?(x: number, y: number): number | undefined; open(index: number): void; dismiss(): void },
  hitsWorld?: (clientX: number, clientY: number) => boolean, blocked?: () => boolean,
  wheelTick?: (speed: number, accent: boolean) => void, touchCrankStop?: () => void) {
  const teeth = wheelTick && new WheelDetents(wheelTick);
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const pointers = new Map<number, Vector2>();
  const before = new Vector2(), after = new Vector2();
  const center = new Vector2();

  const tapStart = new Vector2();
  const tapTolerance = 8;
  let balloonTap: { pointer: number; offerUntil: number } | undefined;
  let fieldTap: { pointer: number; activate: () => void } | undefined;
  let stationTap: { pointer: number; index: number } | undefined;
  let dismissTapPointer: number | undefined;
  let crankPointer: number | undefined;
  let panPointer: number | undefined;
  let lastAngle: number | undefined;
  let lastTime = 0;
  function pointerPosition(x: number, y: number) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return undefined;
    return after.set((x - rect.left) / rect.width - .5, (y - rect.top) / rect.height - .5);
  }

  function move(fromX: number, fromY: number, toX: number, toY: number, scale = 1, angle = 0) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    before.set((fromX - rect.left) / rect.width - .5, (fromY - rect.top) / rect.height - .5);
    after.set((toX - rect.left) / rect.width - .5, (toY - rect.top) / rect.height - .5);
    if (mode === 'game') world.zoomCamera(before, after, scale);
    else world.moveCamera(before, after, scale, angle);
  }

  canvas.addEventListener('pointerdown', event => {
    if (hitsWorld && !hitsWorld(event.clientX, event.clientY)) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, new Vector2(event.clientX, event.clientY));
    const primaryDrag = pointers.size === 1 && event.button === 0;
    balloonTap = undefined;
    stationTap = undefined;
    fieldTap = undefined;
    dismissTapPointer = undefined;
    if (primaryDrag) {
      tapStart.set(event.clientX, event.clientY);
      if (stations && world.holdStationView()) dismissTapPointer = event.pointerId;
    } else if (pointers.size > 1) {
      stations?.dismiss();
      if (stations) world.releaseStationView();
    }
    if (primaryDrag && openBalloonOffer) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width && rect.height) {
        const offerUntil = world.balloonOfferAt(after.set(2 * (event.clientX - rect.left) / rect.width - 1,
          1 - 2 * (event.clientY - rect.top) / rect.height));
        if (offerUntil !== undefined) {
          balloonTap = { pointer: event.pointerId, offerUntil };
        }
      }
    }
    const start = primaryDrag && pointerPosition(event.clientX, event.clientY);
    const action = start && !balloonTap ? stations?.fieldActionAt?.(start.x, start.y) : undefined;
    if (action) fieldTap = { pointer: event.pointerId, activate: action };
    const marker = start ? stations?.markerAt?.(start.x, start.y) : undefined;
    const onDoor = start && marker === undefined && !action && !balloonTap && world.hitsDoor(start);
    if (start && stations && !action && !onDoor && !balloonTap) {
      const index = marker ?? world.stationAt(start, 18 / canvas.clientWidth);
      if (index !== undefined) {
        stationTap = { pointer: event.pointerId, index };
      }
    }
    lastAngle = onDoor ? world.doorPointerAngle(start) : undefined;
    world.setCrankPointer(lastAngle);
    crankPointer = onDoor && (mode === 'game' || lastAngle !== undefined) ? event.pointerId : undefined;
    panPointer = mode === 'game' && start && !onDoor ? event.pointerId : undefined;
    lastTime = event.timeStamp;
    if (crankPointer !== undefined) teeth?.begin(lastTime);
  }, options);

  function cancelGestures() {
    if (!pointers.size) return;
    pointers.clear();
    crankPointer = panPointer = dismissTapPointer = undefined;
    balloonTap = stationTap = fieldTap = undefined;
    world.setCrankPointer(undefined);
    if (stations) world.releaseStationView();
  }

  function movePointer(event: PointerEvent) {
    const point = pointers.get(event.pointerId);
    if (!point) return;
    if (blocked?.()) { cancelGestures(); return; }
    const x = event.clientX, y = event.clientY;
    if (point.x === x && point.y === y) return;
    if (dismissTapPointer === event.pointerId || balloonTap?.pointer === event.pointerId || fieldTap?.pointer === event.pointerId || stationTap?.pointer === event.pointerId) {
      if (Math.hypot(x - tapStart.x, y - tapStart.y) <= tapTolerance) return;
      if (dismissTapPointer === event.pointerId) stations?.dismiss();
      dismissTapPointer = undefined;
      balloonTap = undefined;
      fieldTap = undefined;
      stationTap = undefined;
    }
    if (pointers.size === 1) {
      if (event.pointerId === crankPointer) {
        const position = pointerPosition(x, y);
        const a = position && world.doorPointerAngle(position);
        if (a !== undefined && lastAngle !== undefined) {
          const delta = a - lastAngle;
          const travel = Math.atan2(Math.sin(delta), Math.cos(delta));
          const wasAtStop = world.atCrankStop;
          if (world.crank(travel, (event.timeStamp - lastTime) / 1000)) teeth?.advance(travel, event.timeStamp);
          if (!wasAtStop && world.atCrankStop && event.pointerType === 'touch') touchCrankStop?.();
        } else {
          // Acquire or release the grip when the pointer crosses the hub.
          world.setCrankPointer(a);
        }
        lastAngle = a; lastTime = event.timeStamp;
      } else if (event.pointerId === panPointer) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width && rect.height) {
          world.panCamera(after.set((x - point.x) / rect.width, (y - point.y) / rect.height));
        }
      } else if (mode === 'lab' && event.buttons === 2) {
        const angle = (x - point.x) * Math.PI * 2 / canvas.clientWidth;
        world.moveCamera(center, center, 1, angle);
      } else if (mode === 'lab') {
        move(point.x, point.y, x, y);
      }
    } else if (pointers.size === 2) {
      for (const other of pointers.values()) {
        if (other === point) continue;
        const dx = point.x - other.x, dy = point.y - other.y;
        const nx = x - other.x, ny = y - other.y;
        const distance = Math.hypot(dx, dy), nextDistance = Math.hypot(nx, ny);
        const apart = distance > 4 && nextDistance > 4;
        move((point.x + other.x) / 2, (point.y + other.y) / 2,
          (x + other.x) / 2, (y + other.y) / 2,
          apart ? nextDistance / distance : 1,
          apart ? Math.atan2(ny, nx) - Math.atan2(dy, dx) : 0);
      }
    }
    point.set(x, y);
  }
  canvas.addEventListener('pointermove', event => {
    // Preserve the path around the hub when the browser batches several touch samples.
    if (crankPointer === event.pointerId) {
      for (const sample of event.getCoalescedEvents?.() ?? []) movePointer(sample);
    }
    movePointer(event);
  }, options);

  const release = (event: PointerEvent) => {
    if (blocked?.()) { cancelGestures(); return; }
    if (event.type === 'pointerup' && (event.pointerId === panPointer || event.pointerId === crankPointer)) movePointer(event);
    if (!pointers.delete(event.pointerId)) return;
    const station = stationTap?.pointer === event.pointerId ? stationTap : undefined;
    if (station) stationTap = undefined;
    const field = fieldTap?.pointer === event.pointerId ? fieldTap : undefined;
    if (field) fieldTap = undefined;
    const tap = balloonTap?.pointer === event.pointerId ? balloonTap : undefined;
    if (tap) balloonTap = undefined;
    if (panPointer === event.pointerId) panPointer = undefined;
    // The finger left on the glass continues the pinch as a drag, even over the crank.
    if (mode === 'game' && pointers.size === 1) panPointer = pointers.keys().next().value;
    if (crankPointer === event.pointerId) { crankPointer = undefined; world.setCrankPointer(undefined); }
    const isTap = event.type === 'pointerup' && (!hitsWorld || hitsWorld(event.clientX, event.clientY)) && Math.hypot(event.clientX - tapStart.x, event.clientY - tapStart.y) <= tapTolerance;
    if (dismissTapPointer === event.pointerId) {
      if (event.type === 'pointerup' && !(station && isTap)) stations?.dismiss();
      dismissTapPointer = undefined;
    }
    if (!pointers.size && stations) world.releaseStationView();
    if (field && isTap) field.activate();
    if (station && isTap) stations?.open(station.index);
    if (tap && isTap) {
      openBalloonOffer?.(tap.offerUntil);
    }
  };
  canvas.addEventListener('pointerup', release, options);
  canvas.addEventListener('pointercancel', release, options);
  canvas.addEventListener('lostpointercapture', release, options);

  canvas.addEventListener('wheel', event => {
    if (hitsWorld && !hitsWorld(event.clientX, event.clientY)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    const delta = (event.deltaY || event.deltaX) * unit;
    const x = event.clientX, y = event.clientY;
    move(x, y, x, y, Math.exp(-delta * (event.ctrlKey ? .01 : .002)));
  }, { ...options, passive: false });

  window.addEventListener('blur', cancelGestures, options);
  return () => { listeners.abort(); cancelGestures(); };
}
