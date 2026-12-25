import assert from 'node:assert/strict';
import test from 'node:test';
import { EventBoundary, FederatedPointerEvent } from 'pixi.js';
import 'pixi.js/events';
import { ShopScroll } from '../../src/ui/boxes/ShopScroll';

function list() {
  Object.assign(globalThis, { window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }), document: new EventTarget() });
  const list = new ShopScroll(1000, true);
  list.layout(0, 400, 1);
  const boundary = new EventBoundary(list.root);
  const track = list.root.getChildByLabel('Scrollbar')!;
  const thumb = list.root.getChildByLabel('Scroll thumb')!;
  function pointer(type: string, y: number, time: number, bar = false) {
    const e = new FederatedPointerEvent(boundary);
    Object.assign(e, { pointerId: 1, button: 0, isPrimary: true, timeStamp: time, target: bar ? track : list.content });
    e.global.set(bar ? 382 : 100, y);
    if (type === 'move') boundary.dispatch.emit('pointermove', e);
    else list.root.emit(type === 'down' ? 'pointerdowncapture' : 'pointerup', e);
  }
  return { list, thumb, pointer };
}

test('pulling past the bottom compresses the thumb, reverses smoothly and springs to the exact edge', () => {
  const { list: view, thumb, pointer } = list();
  view.scrollTo(600);
  pointer('down', 350, 0);
  pointer('move', 270, 20);
  const firstPull = -view.content.y - 600;
  pointer('move', 190, 40);
  const fullPull = -view.content.y - 600;
  assert.ok(firstPull > 0 && fullPull > firstPull && fullPull < 2 * firstPull);
  assert.ok(thumb.scale.y < 1);
  assert.equal(thumb.y + thumb.height, 400);
  pointer('move', 270, 60);
  assert.equal(-view.content.y - 600, firstPull);
  pointer('up', 270, 190);
  view.update(1 / 60);
  assert.ok(-view.content.y - 600 < firstPull && -view.content.y > 600);
  for (let i = 0; i < 60; i++) view.update(1 / 60);
  assert.equal(-view.content.y, 600);
  assert.equal(thumb.scale.y, 1);
  view.root.destroy({ children: true });
});

test('a flick glides into the edge consistently at different frame rates, while a thumb drag stops on release', () => {
  function glide(hz: number) {
    const { list: view, pointer } = list();
    view.scrollTo(320);
    pointer('down', 300, 0);
    pointer('move', 220, 32);
    pointer('up', 220, 32);
    for (let i = 0; i < hz / 5; i++) view.update(1 / hz);
    const offset = -view.content.y;
    view.root.destroy({ children: true });
    return offset;
  }
  const peak = glide(30);
  assert.ok(peak > 600 && peak < 650);
  assert.ok(Math.abs(peak - glide(120)) < .001);

  const { list: view, pointer } = list();
  pointer('down', 15, 0, true);
  pointer('move', 115, 32, true);
  pointer('up', 115, 32, true);
  view.update(.1);
  assert.equal(-view.content.y, 250);
  view.root.destroy({ children: true });
});
