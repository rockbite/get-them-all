import assert from 'node:assert/strict';
import test from 'node:test';
import { protectGameSurface } from '../../src/app/gameSurface';

class SurfaceNode extends EventTarget {
  parentElement: SurfaceElement | null = null;
}
class SurfaceElement extends SurfaceNode {
  isContentEditable = false;
  constructor(readonly tagName = 'MAIN') { super(); }
  matches(selector: string) {
    assert.equal(selector, 'input, textarea');
    return this.tagName === 'INPUT' || this.tagName === 'TEXTAREA';
  }
}

const devices = {
  iphone: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 },
  ipad: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', platform: 'MacIntel', maxTouchPoints: 5 },
  android: { userAgent: 'Mozilla/5.0 (Linux; Android 15)', platform: 'Linux aarch64', maxTouchPoints: 5 },
  desktop: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', platform: 'MacIntel', maxTouchPoints: 0 },
};

for (const [device, navigator] of Object.entries(devices)) {
  test(`${device}: root blocks editing gestures, preserves gameplay and exempts real inputs`, t => {
    for (const [name, value] of Object.entries({ Node: SurfaceNode, HTMLElement: SurfaceElement, navigator })) {
      const original = Object.getOwnPropertyDescriptor(globalThis, name);
      Object.defineProperty(globalThis, name, { configurable: true, value });
      t.after(() => {
        if (original) Object.defineProperty(globalThis, name, original);
        else Reflect.deleteProperty(globalThis, name);
      });
    }
    const host = new SurfaceElement();
    const stop = protectGameSurface(host as unknown as HTMLElement);
    t.after(stop);
    const send = (type: string, target: SurfaceNode = host) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      // Model a bubbling event from a descendant, including a newly added canvas.
      Object.defineProperty(event, 'target', { value: target });
      let received = false;
      host.addEventListener(type, () => { received = true; }, { once: true });
      host.dispatchEvent(event);
      assert.equal(received, true, 'the guard must never stop game event propagation');
      return event.defaultPrevented;
    };
    const canvas = new SurfaceElement('CANVAS');
    const text = new SurfaceNode();
    text.parentElement = new SurfaceElement('SPAN');
    for (const target of [host, canvas, text]) {
      for (const type of ['selectstart', 'contextmenu', 'dragstart']) {
        assert.equal(send(type, target), true, type);
      }
      assert.equal(send('touchstart', target), device === 'iphone' || device === 'ipad');
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchmove', 'touchend', 'wheel', 'click']) {
        assert.equal(send(type, target), false, `${type} stays available to game controls`);
      }
    }
    const editable = new SurfaceElement('SPAN');
    editable.isContentEditable = true;
    const editableText = new SurfaceNode();
    editableText.parentElement = editable;
    for (const field of [new SurfaceElement('INPUT'), new SurfaceElement('TEXTAREA'), editable, editableText]) {
      for (const type of ['touchstart', 'selectstart', 'contextmenu', 'dragstart', 'beforeinput', 'input', 'paste', 'copy', 'cut', 'keydown', 'compositionstart']) {
        assert.equal(send(type, field), false, `${type} remains native in editing fields`);
      }
    }
    stop();
    for (const type of ['touchstart', 'selectstart', 'contextmenu', 'dragstart']) {
      assert.equal(send(type, canvas), false, 'disposing removes all listeners');
    }
  });
}
