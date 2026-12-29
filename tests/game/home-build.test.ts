import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import { BigNumber } from '../../src/game-data/BigNumber';
import { rescueLayouts, rescueMaximumReward } from '../../src/game/minigame/RescueLayout';
import { RescueSave } from '../../src/storage/RescueSave';
import type { HudKit } from '../../src/ui/HudKit';
import { HudModal } from '../../src/ui/HudModal';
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
  if (funded) { save.settle(1, rescueMaximumReward(rescueLayouts[0]), true); save.completeParkArrival(); }
  const requests: string[] = [];
  let rescues = 0;
  const screen = new BuildScreen(kit, save, {
    build: (id, part) => { requests.push(part); if (id && save.buildParkPart(id, part)) screen.setSceneBusy(true); },
    rescue: () => { rescues++; },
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
  return { storage, save, screen, tap, requests, rescues: () => rescues };
}

test('an unaffordable Build action stays enabled, reports the shortfall and never buys a part', () => {
  const f = fixture(false);
  try {
    f.save.grantParkHappiness(new BigNumber('1000')); f.screen.update(0);
    const writes = f.storage.writes;
    f.tap('park-build-marker');
    assert.equal(f.screen.inspect().construction.open, true);
    assert.match(f.screen.inspect().action.label!, /Supports and stairs: 4 Gems/);
    assert.equal(f.screen.inspect().action.enabled, true);
    f.tap('park-build-action');
    assert.equal(f.storage.writes, writes); assert.deepEqual(f.requests, []);
    assert.equal(f.screen.inspect().construction.open, true);
    assert.deepEqual(f.screen.inspect().construction.shortfall, { open: true, missing: '4e0' });
    assert.equal(f.save.parkParts(1), 0);
  } finally { f.screen.destroy(); }
});

test('the gem shortfall offers Rescue without spending, while dismissal keeps construction open', () => {
  const f = fixture(false);
  try {
    f.save.settle(1, new BigNumber('3'), false); f.screen.update(0);
    const writes = f.storage.writes, tickets = f.save.tickets.toSaveString();
    f.tap('park-build-marker'); f.tap('park-build-action');
    assert.deepEqual(f.screen.inspect().construction.shortfall, { open: true, missing: '1e0' });
    assert.equal(f.screen.inspect().action.enabled, false, 'the suggestion shields the Build control');
    HudModal.top!.dismiss();
    f.screen.update(1);
    assert.equal(f.rescues(), 0);
    assert.equal(f.screen.inspect().construction.open, true);
    assert.equal(f.screen.inspect().construction.shortfall.open, false);
    f.tap('park-build-action'); f.tap('shortfall-rescue');
    assert.equal(f.rescues(), 1);
    assert.equal(f.screen.inspect().construction.open, false);
    assert.equal(f.screen.inspect().construction.shortfall.open, false);
    assert.equal(f.storage.writes, writes);
    assert.equal(f.save.gems.toSaveString(), '3e0');
    assert.equal(f.save.tickets.toSaveString(), tickets);
    assert.deepEqual(f.requests, []);
  } finally { f.screen.destroy(); }
});

test('closing construction also retires its gem suggestion', () => {
  const f = fixture(false);
  try {
    f.tap('park-build-marker'); f.tap('park-build-action');
    f.screen.closePopup();
    assert.equal(f.screen.inspect().construction.shortfall.open, false);
    f.tap('shortfall-rescue');
    assert.equal(f.rescues(), 0, 'hidden suggestion cannot navigate');
  } finally { f.screen.destroy(); }
});

test('accepted purchase updates the next part immediately and cannot be repeated during animation', () => {
  const f = fixture();
  try {
    f.tap('park-build-marker');
    const writes = f.storage.writes;
    f.tap('park-build-action');
    assert.equal(f.save.parkParts(1), 1); assert.deepEqual(f.save.parkUnlocked, []);
    assert.equal(f.storage.writes, writes + 1); assert.equal(f.save.gems.compareTo(new BigNumber('8')), 0);
    assert.match(f.screen.inspect().action.label!, /Slide ramp: 12 Gems/);
    assert.equal(f.screen.inspect().action.enabled, false);
    f.tap('park-build-action'); assert.deepEqual(f.requests, ['supports']);
    f.screen.setSceneBusy(false); f.tap('park-build-action');
    assert.deepEqual(f.requests, ['supports'], '8 gems cannot buy the 12-gem ramp');
    f.save.settle(2, new BigNumber('4'), false); f.screen.update(0); f.tap('park-build-action');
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

test('the tutorial follows the active build control, resumes after dialog dismissal and ends on purchase', () => {
  const f = fixture();
  try {
    f.screen.update(0);
    assert.equal(f.screen.inspect().tutorial.target, 'marker');
    f.tap('park-build-marker'); f.screen.update(0);
    assert.equal(f.screen.inspect().tutorial.target, 'purchase');
    const writes = f.storage.writes;
    f.screen.closePopup(); f.screen.placeMarker(180, 250, true); f.screen.update(0);
    assert.equal(f.screen.inspect().tutorial.target, 'marker');
    assert.equal(f.storage.writes, writes, 'opening and closing the quote never completes the tutorial');
    f.tap('park-build-marker'); f.screen.update(0);
    f.tap('park-build-action', true); f.screen.update(0);
    assert.equal(f.screen.inspect().tutorial.target, 'purchase');
    f.tap('park-build-action'); f.screen.update(0);
    assert.equal(f.screen.inspect().tutorial.target, null);
    assert.equal(f.screen.inspect().tutorial.step, 'complete');
  } finally { f.screen.destroy(); }
});

test('unfunded attempts have no build hand even when the construction dialog is opened manually', () => {
  const f = fixture(false);
  try {
    f.save.settle(1, new BigNumber('3'), false); f.screen.update(0);
    assert.equal(f.screen.inspect().tutorial.target, null);
    f.tap('park-build-marker'); f.screen.update(0);
    assert.equal(f.screen.inspect().tutorial.target, null);
    assert.equal(f.screen.inspect().action.enabled, true);
  } finally { f.screen.destroy(); }
});

test('the build marker and hand wait until the rescued crowd arrival has been saved', () => {
  const f = fixture(false);
  try {
    f.save.settle(1, new BigNumber('12'), true);
    f.screen.placeMarker(180, 250, true); f.screen.update(0);
    assert.equal(f.screen.inspect().marker.visible, false);
    assert.equal(f.screen.inspect().tutorial.target, null);
    f.screen.openConstruction(1);
    assert.equal(f.screen.inspect().construction.open, false);
    f.save.completeParkArrival();
    f.screen.placeMarker(180, 250, true); f.screen.update(0);
    assert.equal(f.screen.inspect().tutorial.target, 'marker');
  } finally { f.screen.destroy(); }
});
