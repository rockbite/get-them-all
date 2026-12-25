import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, updateRenderGroupTransforms } from 'pixi.js';
import 'pixi.js/events';
import type { DevicePreferences } from '../../src/accounts/DevicePreferences';
import { CLIENT_VERSION } from '../../src/shared/constants';
import { HudInput } from '../../src/ui/HudInput';
import type { PlayerPanel } from '../../src/ui/player/PlayerPanel';
import { settingsPage } from '../../src/ui/player/SettingsPage';

test('Settings requires ten consecutive fast taps and resets on pauses, reopening and activation', t => {
  Object.assign(globalThis, { window: new EventTarget(), document: new EventTarget(), Element: class {} });
  let now = 0, opens = 0;
  t.mock.method(performance, 'now', () => now);
  const root = new Container({ eventMode: 'passive', isRenderGroup: true });
  const face = root.addChild(new Container());
  const input = new HudInput(root);
  t.after(() => { input.destroy(); root.destroy({ children: true }); });
  const labels: string[] = [];
  // Keep real Pixi input and pointer routing; only the unrelated Settings artwork is stubbed.
  const panel = {
    face, height: 0, dialog: { input },
    frame(_width: number, height: number) {
      this.height = height;
      for (const child of face.removeChildren()) child.destroy({ children: true });
      input.begin();
    },
    text(value: string) { labels.push(value); return new Container(); },
    kit: { icon() {}, label: () => new Container() },
    motion: () => () => {}, control() {}, well() {}, line() {}, tile() {}, languageTile() {},
  };
  const draw = (debuggerEnabled = true) => {
    settingsPage(panel as unknown as PlayerPanel,
      { music: 1, sound: 1, quality: 'High', frameRate: 60 } as DevicePreferences,
      { showAdsDebugger: debuggerEnabled ? () => { opens++; } : undefined }, () => {},
      { owned: false, shown: false, toggle: () => false }, () => {}, () => {}, () => {}, false);
    input.end();
    updateRenderGroupTransforms(root.renderGroup!);
  };
  draw(false);
  assert.equal(input.get('settings-version'), undefined, 'production has no hidden debugger tap target');
  draw();
  assert.ok(labels.includes(`Version ${CLIENT_VERSION}`));
  const boundary = new EventBoundary(root);
  const tap = () => {
    const node = input.get('settings-version')!;
    for (const type of ['pointerdown', 'pointerup']) {
      const event = new FederatedPointerEvent(boundary);
      Object.assign(event, { type, button: 0, pointerType: 'touch', isPrimary: true, pointerId: 1 });
      event.global.set(node.x + 10, node.y + 10);
      boundary.mapEvent(event);
    }
  };
  for (let i = 0; i < 9; i++) { now += 400; tap(); }
  assert.equal(opens, 0);
  now += 400; tap();
  assert.equal(opens, 1);
  tap();
  assert.equal(opens, 1, 'activation consumes the previous sequence');

  draw();
  for (let i = 0; i < 10; i++) { now += 600; tap(); }
  assert.equal(opens, 1, 'slow taps never build up a sequence');

  draw();
  for (let i = 0; i < 9; i++) { now += 100; tap(); }
  now += 501; tap();
  assert.equal(opens, 1, 'nine rapid taps then a pause must not open, even within five seconds');
  for (let i = 0; i < 8; i++) { now += 100; tap(); }
  assert.equal(opens, 1, 'the tap after a pause starts a fresh sequence at one');
  draw();
  tap();
  assert.equal(opens, 1, 'reopening discards the previous nine taps');
  for (let i = 0; i < 9; i++) { now += 500; tap(); }
  assert.equal(opens, 2, 'the reopened target has one current handler');
  draw(false);
  assert.equal(input.get('settings-version')?.visible, false, 'removing the debugger capability disables a retained target');
  for (let i = 0; i < 10; i++) { now += 100; tap(); }
  assert.equal(opens, 2, 'the disabled target cannot open the debugger');
});
