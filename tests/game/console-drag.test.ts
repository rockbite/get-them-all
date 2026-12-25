import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test, { type TestContext } from 'node:test';
import type { Container, FederatedPointerEvent } from 'pixi.js';
import { trackConsoleDrag } from '../../src/debug/ConsoleDrag';

function fixture(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window'), window = new EventTarget();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const stage = Object.assign(new EventEmitter(), { isInteractive: () => false });
  const root = Object.assign(new EventEmitter(), { isInteractive: () => true });
  const pad = Object.assign(new EventEmitter(), { isInteractive: () => true }), bus = new EventEmitter();
  const event = (type: string, x: number, buttons = 1, pointerId = 1, button = 0) => ({
    type, pointerId, pointerType: 'mouse', buttons, button, clientX: x,
    manager: { rootTarget: stage, dispatch: bus }, composedPath: () => [stage, root, pad],
  }) as unknown as FederatedPointerEvent;
  return { root, pad, bus, window, event };
}

test('leaving the pitch pad finishes at its edge and re-entry cannot bridge or overwrite the drawing', t => {
  const f = fixture(t), positions: number[] = [];
  let completed = 0;
  const start = (x: number) => trackConsoleDrag(f.event('pointerdown', x), event => positions.push(Math.max(0, Math.min(1, event.clientX))),
    () => { completed++; }, f.pad as unknown as Container);
  start(.2);
  f.bus.emit('pointermove', f.event('pointermove', .6));
  f.pad.emit('pointerleave', f.event('pointerleave', 1.1));
  assert.deepEqual(positions, [.2, .6, 1]); assert.equal(completed, 1);
  f.bus.emit('pointermove', f.event('pointermove', .3));
  f.bus.emit('pointerupoutside', f.event('pointerupoutside', .3, 0));
  assert.deepEqual(positions, [.2, .6, 1], 'returning with the button held does not resume the stroke');
  assert.equal(completed, 1, 'the later release cannot complete the same gesture twice');
  const cancel = start(.3);
  assert.deepEqual(positions, [.2, .6, 1, .3], 'a fresh press starts a separate stroke'); cancel();
});

test('sliders commit a clamped game-edge value and require a fresh press after leaving the canvas', t => {
  const f = fixture(t), values: number[] = [];
  let completed = 0;
  trackConsoleDrag(f.event('pointerdown', .3), event => values.push(Math.max(0, Math.min(1, event.clientX))), () => { completed++; });
  f.root.emit('pointerleave', f.event('pointerleave', -1));
  f.bus.emit('pointermove', f.event('pointermove', .9));
  assert.deepEqual(values, [.3, 0]); assert.equal(completed, 1);
  assert.equal(f.bus.listenerCount('pointermove'), 0); assert.equal(f.root.listenerCount('pointerleave'), 0);
});

test('a missed mouse release stops editing on the first unpressed move and ignores other pointers', t => {
  const f = fixture(t), values: number[] = [];
  let completed = 0;
  trackConsoleDrag(f.event('pointerdown', .2), event => values.push(event.clientX), () => { completed++; });
  f.bus.emit('pointermove', f.event('pointermove', .9, 1, 2));
  f.root.emit('pointerleave', f.event('pointerleave', .9, 1, 2));
  f.bus.emit('pointerup', f.event('pointerup', .2, 1, 1, 2));
  f.bus.emit('pointermove', f.event('pointermove', .6));
  f.bus.emit('pointermove', f.event('pointermove', .9, 0));
  f.bus.emit('pointermove', f.event('pointermove', .7));
  assert.deepEqual(values, [.2, .6]); assert.equal(completed, 0);
});

test('blur, pointer cancellation and owner cleanup end a drag without auditioning or leaving listeners', t => {
  const f = fixture(t);
  let changed = 0, completed = 0;
  for (const reason of ['blur', 'pointercancel', 'owner']) {
    const cancel = trackConsoleDrag(f.event('pointerdown', .2), () => { changed++; }, () => { completed++; });
    if (reason === 'blur') f.window.dispatchEvent(new Event('blur'));
    else if (reason === 'owner') cancel();
    else f.bus.emit('pointercancel', f.event('pointercancel', .3, 0));
    f.bus.emit('pointermove', f.event('pointermove', .8));
    assert.equal(f.bus.listenerCount('pointermove'), 0); assert.equal(f.root.listenerCount('pointerleave'), 0);
  }
  assert.equal(changed, 3); assert.equal(completed, 0);
});
