import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import { BigNumber } from '../../src/game-data/BigNumber';
import { parkAttractions } from '../../src/game/park/ParkCatalog';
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
  const labels: (Sprite & { text: string })[] = [];
  const kit = {
    icon: sprite, pill: sprite, panel: sprite, texture: () => Texture.WHITE,
    label: (parent: Container, text: string) => {
      const label = Object.assign(sprite(parent), { text, style: {} });
      labels.push(label);
      return label;
    },
  } as unknown as HudKit;
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  if (funded) save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  const buildRequests: number[] = [];
  let gateFocus = 0, nextFocus = 0;
  const screen = new BuildScreen(kit, save, {
    build: id => {
      buildRequests.push(id);
      if (save.unlockParkAttraction(id)) screen.setSceneBusy(true);
    },
    focusGate: () => { gateFocus++; },
    focusNext: () => { nextFocus++; },
  });
  screen.layout({ pixelsPerUnit: 1, height: 844, top: 0, bottom: 0,
    contentTop: 56, contentHeight: 708, navigationY: 764 });
  screen.root.visible = true;
  const tap = (id = 'park-build-action', cancel = false) => {
    const matches = screen.root.getChildrenByLabel(id, true);
    assert.equal(matches.length, 1);
    const event = new FederatedPointerEvent(new EventBoundary(screen.root));
    Object.assign(event, { button: 0, isPrimary: true, pointerId: 1 });
    matches[0].emit('pointerdown', event);
    matches[0].emit(cancel ? 'pointerupoutside' : 'pointerup', event);
  };
  return { storage, save, screen, tap, buildRequests,
    text: () => labels.filter(label => !label.destroyed).map(label => label.text),
    gateFocus: () => gateFocus, nextFocus: () => nextFocus };
}

test('unaffordable first attraction keeps its disabled gem price without invoking a purchase', () => {
  const { storage, save, screen, tap, buildRequests } = fixture(false);
  try {
    save.grantParkHappiness(new BigNumber('1000'));
    screen.update(0);
    assert.equal(screen.inspect().action.enabled, false);
    assert.match(screen.inspect().action.label, /Trampoline: 12 Gems/);
    const writes = storage.writes;
    tap();
    assert.deepEqual(buildRequests, []);
    assert.deepEqual(save.parkUnlocked, []);
    assert.equal(storage.writes, writes);
    assert.doesNotMatch(screen.inspect().action.label, /Rescue/);
  } finally { screen.destroy(); }
});

test('one accepted Build action commits one unlock and disables repeated input while its reveal is busy', () => {
  const { storage, save, screen, tap, buildRequests } = fixture();
  try {
    const writes = storage.writes;
    assert.equal(screen.inspect().action.enabled, true);
    tap();
    assert.deepEqual(buildRequests, [parkAttractions[0].id]);
    assert.deepEqual(save.parkUnlocked, [parkAttractions[0].id]);
    assert.equal(save.gems.toSaveString(), '0');
    assert.equal(storage.writes, writes + 1);
    assert.equal(screen.inspect().busy, true);
    assert.equal(screen.inspect().action.enabled, false);
    save.grantParkHappiness(parkAttractions[1].cost);
    screen.update(0);
    tap();
    assert.deepEqual(buildRequests, [parkAttractions[0].id], 'an affordable next ride cannot bypass the busy state');
    screen.setSceneBusy(false);
    assert.equal(screen.inspect().action.enabled, true);
    assert.match(screen.inspect().action.label, /Slide/);
  } finally { screen.destroy(); }
});

test('the next action uses Happiness affordability rather than the gem balance', () => {
  const { save, screen, tap } = fixture();
  try {
    tap();
    screen.setSceneBusy(false);
    save.addDebugGems();
    screen.update(0);
    assert.match(screen.inspect().action.label, /Happiness/);
    assert.equal(screen.inspect().action.enabled, false);
    save.grantParkHappiness(parkAttractions[1].cost);
    screen.update(0);
    assert.equal(screen.inspect().action.enabled, true);
    const gems = save.gems.toSaveString();
    tap();
    assert.deepEqual(save.parkUnlocked, [parkAttractions[0].id, parkAttractions[1].id]);
    assert.equal(save.gems.toSaveString(), gems);
    assert.equal(save.happiness.toSaveString(), '0');
  } finally { screen.destroy(); }
});

test('save-error presentation preserves the action and clears only when its owner requests it', () => {
  const { storage, screen, text } = fixture();
  try {
    const writes = storage.writes;
    screen.setSaveError(true);
    assert.equal(screen.inspect().saveError, true);
    assert.equal(screen.inspect().action.enabled, true);
    assert.ok(text().includes('Could not save. Tap to retry.'));
    screen.update(1);
    assert.equal(screen.inspect().saveError, true);
    assert.equal(storage.writes, writes, 'redrawing an error cannot retry a save');
    screen.setSaveError(false);
    assert.equal(screen.inspect().saveError, false);
    assert.ok(!text().includes('Could not save. Tap to retry.'));
  } finally { screen.destroy(); }
});

test('camera controls focus the gate or next attraction without purchasing or rotating the gate', () => {
  const { storage, screen, tap, gateFocus, nextFocus, buildRequests } = fixture();
  try {
    const writes = storage.writes;
    tap('park-gate-focus');
    tap('park-focus-next');
    assert.equal(gateFocus(), 1);
    assert.equal(nextFocus(), 1);
    assert.deepEqual(buildRequests, []);
    assert.equal(storage.writes, writes);
  } finally { screen.destroy(); }
});

test('cancelled presses and hidden Build screens cannot purchase an attraction', () => {
  const { storage, screen, tap, buildRequests } = fixture();
  try {
    const writes = storage.writes;
    tap('park-build-action', true);
    screen.root.visible = false;
    tap();
    assert.equal(screen.inspect().action.enabled, false);
    assert.deepEqual(buildRequests, []);
    assert.equal(storage.writes, writes);
  } finally { screen.destroy(); }
});

test('a complete park removes the construction action while keeping camera navigation available', () => {
  const { save, screen, tap, gateFocus, buildRequests } = fixture();
  try {
    save.unlockParkAttraction(parkAttractions[0].id);
    for (let index = 1; index < parkAttractions.length; index++) {
      save.grantParkHappiness(parkAttractions[index].cost);
      save.unlockParkAttraction(parkAttractions[index].id);
    }
    screen.update(0);
    assert.equal(screen.inspect().action.enabled, false);
    tap();
    assert.deepEqual(buildRequests, []);
    tap('park-gate-focus');
    assert.equal(gateFocus(), 1);
  } finally { screen.destroy(); }
});
