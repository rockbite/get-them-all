import assert from 'node:assert/strict';
import test from 'node:test';
import { Container } from 'pixi.js';
import type { HudKit } from '../../src/ui/HudKit';
import { GameTextField } from '../../src/ui/GameTextField';

test('the native editor follows the Pixi field, retains selection and normalizes pasted input', t => {
  const browserDocument = new EventTarget() as EventTarget & { activeElement: Input | null; createElement: () => Input };
  class Input extends EventTarget {
    value = '';
    disabled = false;
    selectionStart = 0;
    selectionEnd = 0;
    selectionDirection = 'none';
    style = { setProperty() {}, transform: '', left: '', top: '', width: '', height: '', fontSize: '' };
    setAttribute() {}
    focus() { browserDocument.activeElement = this; this.dispatchEvent(new Event('focus')); }
    blur() { browserDocument.activeElement = null; this.dispatchEvent(new Event('blur')); }
    select() { this.setSelectionRange(0, this.value.length); }
    setSelectionRange(start: number, end: number, direction = 'none') {
      this.selectionStart = start; this.selectionEnd = end; this.selectionDirection = direction;
      this.dispatchEvent(new Event('select'));
    }
    remove() { if (browserDocument.activeElement === this) this.blur(); }
  }
  browserDocument.activeElement = null;
  browserDocument.createElement = () => new Input();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: browserDocument });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const host = Object.assign(new EventTarget(), { append() {} });
  const label = Object.assign(new Container(), {
    text: '', style: { fontFamily: 'Gate bold' }, measureWidth: (text: string) => text.length * 9,
  });
  const kit = { label: (parent: Container) => parent.addChild(label) } as unknown as HudKit;
  const panel = new Container({ eventMode: 'passive' });
  panel.position.set(25, 200);
  panel.scale.set(2);
  let changes = 0;
  const field = new GameTextField(host as unknown as HTMLElement, kit, {
    label: 'Username', placeholder: 'Username', size: 18, color: 0, muted: 0, centered: true,
    normalize: value => value.replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 20),
  }, () => changes++);
  panel.addChild(field.root);
  const target = panel.addChild(new Container({ eventMode: 'static' }));
  field.input.value = 'Player';
  field.place(28, 100, 284);
  field.bind(target);
  field.focus(true);
  const input = field.input as unknown as Input;
  assert.equal(browserDocument.activeElement, input);
  assert.equal(input.style.transform, '', 'native editing geometry uses layout, never a CSS transform');
  assert.deepEqual([input.style.left, input.style.top, input.style.width, input.style.height],
    ['81px', '356px', '568px', '88px']);
  assert.equal(input.style.fontSize, '36px');
  assert.equal(label.visible, false, 'only the native text is shown while editing');
  assert.deepEqual([input.selectionStart, input.selectionEnd], [0, 6]);

  // A user-selected range must survive a redraw and a keyboard-driven panel move.
  const pointer = { button: 0, pointerId: 1, getLocalPosition: () => ({ x: 0, y: 0 }) };
  target.emit('pointerdown', pointer);
  input.setSelectionRange(1, 4, 'backward');
  field.place(28, 100, 284);
  field.bind(target);
  panel.y = 100;
  field.root.onRender!(null as never);
  assert.equal(input.style.top, '256px');
  target.emit('pointermove', pointer);
  target.emit('pointerup', pointer);
  assert.deepEqual([input.selectionStart, input.selectionEnd, input.selectionDirection], [1, 4, 'backward']);

  // Small screens/dialog fitting must not shrink the CSS font below iOS's zoom threshold.
  panel.scale.set(.75);
  field.root.onRender!(null as never);
  assert.deepEqual([input.style.left, input.style.top, input.style.width, input.style.height],
    ['46px', '158.5px', '213px', '33px']);
  assert.equal(input.style.fontSize, '16px');
  assert.deepEqual([input.selectionStart, input.selectionEnd, input.selectionDirection], [1, 4, 'backward']);

  // Native paste/input goes through the same validation and caret preservation as typing.
  input.value = 'Play!er pasted';
  input.setSelectionRange(7, 7);
  input.dispatchEvent(new Event('input'));
  assert.equal(input.value, 'Player pasted');
  assert.equal(input.selectionStart, 6);
  assert.equal(changes, 1);

  // Losing modal eligibility removes the focused editor instead of covering gameplay.
  target.eventMode = 'none';
  field.root.onRender!(null as never);
  assert.equal(browserDocument.activeElement, null);
  assert.equal(label.visible, true);
  field.focus();
  assert.equal(browserDocument.activeElement, null);
  target.eventMode = 'static';
  field.focus();
  panel.visible = false;
  field.root.onRender!(null as never);
  assert.equal(browserDocument.activeElement, null);
  panel.visible = true;
  field.focus();
  input.disabled = true;
  field.root.onRender!(null as never);
  assert.equal(browserDocument.activeElement, null);
  input.disabled = false;
  field.focus();
  field.destroy();
  assert.equal(browserDocument.activeElement, null);
  panel.destroy({ children: true });
});
