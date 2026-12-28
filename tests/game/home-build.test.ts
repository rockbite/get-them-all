import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import { BigNumber } from '../../src/game-data/BigNumber';
import { rescueLayouts, rescueMaximumReward } from '../../src/game/minigame/RescueLayout';
import { RescueSave } from '../../src/storage/RescueSave';
import type { HudKit } from '../../src/ui/HudKit';
import { BuildScreen } from '../../src/ui/home/BuildScreen';

class MemoryStorage implements Storage {
  readonly values = new Map<string, string>();
  writes = 0;
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); this.writes++; }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

function fixture(funded = true) {
  Object.assign(globalThis, { window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }),
    document: new EventTarget(), Element: class {} });
  const sprite = (parent: Container) => parent.addChild(new Sprite(Texture.EMPTY));
  const kit = {
    icon: sprite, pill: sprite, panel: sprite, rule: sprite, clay: sprite, art: sprite, texture: () => Texture.WHITE,
    label: (parent: Container, text: string) => Object.assign(sprite(parent), { text, style: {} }),
  } as unknown as HudKit;
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  if (funded) save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  const requests: string[] = [];
  let rescues = 0, focuses = 0;
  const screen = new BuildScreen(kit, save, {
    build: (id, part) => { requests.push(part); if (id && save.buildParkPart(id, part)) screen.setSceneBusy(true); },
    rescue: () => { rescues++; }, focusNext: () => { focuses++; },
  });
  screen.root.visible = true;
  screen.layout({ pixelsPerUnit: 1, height: 844, top: 0, bottom: 0, contentTop: 56, contentHeight: 698, navigationY: 762 });
  screen.placeMarker(180, 250, true);
  const tap = (id: string, cancel = false) => {
    const matches = screen.root.getChildrenByLabel(id, true);
    assert.equal(matches.length, 1, id);
    const event = new FederatedPointerEvent(new EventBoundary(screen.root));
    Object.assign(event, { button: 0, isPrimary: true, pointerId: 1 });
    matches[0].emit('pointerdown', event); matches[0].emit(cancel ? 'pointerupoutside' : 'pointerup', event);
  };
  return { storage, save, screen, tap, requests, rescues: () => rescues, focuses: () => focuses };
}

test('the Build marker opens a part quote without paying; insufficient gems keep the price disabled', () => {
  const f = fixture(false);
  try {
    f.save.grantParkHappiness(new BigNumber('1000')); f.screen.update(0);
    const writes = f.storage.writes;
    f.tap('park-build-marker');
    assert.equal(f.screen.inspect().construction.open, true);
    assert.match(f.screen.inspect().action.label!, /Supports and stairs: 6 Gems/);
    assert.equal(f.screen.inspect().action.enabled, false);
    f.tap('park-build-action');
    assert.equal(f.storage.writes, writes); assert.deepEqual(f.requests, []);
    assert.equal(f.focuses(), 1);
  } finally { f.screen.destroy(); }
});

test('accepted purchase updates the next part immediately and cannot be repeated during animation', () => {
  const f = fixture();
  try {
    f.tap('park-build-marker');
    const writes = f.storage.writes;
    f.tap('park-build-action');
    assert.equal(f.save.parkParts(1), 1); assert.deepEqual(f.save.parkUnlocked, []);
    assert.equal(f.storage.writes, writes + 1); assert.equal(f.save.gems.compareTo(new BigNumber('6')), 0);
    assert.match(f.screen.inspect().action.label!, /Slide ramp: 6 Gems/);
    assert.equal(f.screen.inspect().action.enabled, false);
    f.tap('park-build-action'); assert.deepEqual(f.requests, ['supports']);
    f.screen.setSceneBusy(false); f.tap('park-build-action');
    assert.deepEqual(f.requests, ['supports', 'ramp']); assert.deepEqual(f.save.parkUnlocked, [1]);
    assert.equal(f.save.gems.toSaveString(), '0');
    assert.equal(f.screen.inspect().construction.completed, 2);
  } finally { f.screen.destroy(); }
});

test('Rescue replaces the old navigation controls and cancelled/hidden inputs do not purchase', () => {
  const f = fixture();
  try {
    f.tap('park-rescue'); assert.equal(f.rescues(), 1);
    assert.equal(f.screen.root.getChildrenByLabel('park-gate-focus', true).length, 0);
    f.tap('park-build-marker'); const writes = f.storage.writes;
    f.tap('park-build-action', true); assert.equal(f.storage.writes, writes);
    f.screen.root.visible = false; f.tap('park-build-action');
    assert.deepEqual(f.requests, []); assert.equal(f.storage.writes, writes);
  } finally { f.screen.destroy(); }
});

test('save retry is explicit and available independently of construction affordability', () => {
  const f = fixture(false);
  try {
    f.screen.setSaveError(true); f.screen.update(1);
    assert.deepEqual(f.requests, []);
    f.tap('park-save-retry'); assert.deepEqual(f.requests, ['']);
    f.screen.setSaveError(false); assert.equal(f.screen.inspect().saveError, false);
  } finally { f.screen.destroy(); }
});
