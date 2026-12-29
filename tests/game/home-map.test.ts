import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import { BigNumber } from '../../src/game-data/BigNumber';
import { GameMarkerManager } from '../../src/game-markers/GameMarkerManager';
import { registerMarker } from '../../src/game-markers/GameMarkerWidget';
import type { HudKit } from '../../src/ui/HudKit';
import type { HomeModel, RescueLevelStatus } from '../../src/ui/home/HomeModel';
import { homeMarkerProviders, levelMarker, rescueMarker } from '../../src/ui/home/homeMarkers';
import { RescueMapScreen } from '../../src/ui/home/RescueMapScreen';
import { homeFrame } from '../../src/ui/home/HomeLayout';
import { rescueLayouts, rescueSurvivorCount } from '../../src/game/minigame/RescueLayout';

function fixture() {
  Object.assign(globalThis, { window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }),
    document: new EventTarget(), Element: class {} });
  const sprite = (parent: Container) => parent.addChild(new Sprite(Texture.EMPTY));
  const kit = {
    icon: sprite, pill: sprite, rule: sprite, texture: () => Texture.WHITE,
    label: (parent: Container) => Object.assign(sprite(parent), { text: '', style: {} }),
  } as unknown as HudKit;
  const state = { completed: 0, revision: 0 };
  const model: HomeModel = {
    gems: new BigNumber(), happiness: new BigNumber(),
    tickets: new BigNumber('5'), ticketSeconds: () => 0,
    parkUnlocked: [], parkPopulation: 0, parkParts: () => 0, parkBuildTutorial: 'waiting',
    get completedCount() { return state.completed; },
    get revision() { return state.revision; },
    status(id): RescueLevelStatus { return id <= state.completed ? 'completed' : id === state.completed + 1 ? 'available' : 'locked'; },
    bestRescued(id) { return id <= state.completed ? rescueSurvivorCount(rescueLayouts[id - 1]) : undefined; },
  };
  const markers = new GameMarkerManager(homeMarkerProviders(model));
  const opened: number[] = [];
  const map = new RescueMapScreen(kit, model, markers, id => opened.push(id), { render() {} });
  map.layout({ pixelsPerUnit: 1, height: 844, top: 0, bottom: 0, contentTop: 112, contentHeight: 644, navigationY: 764 });
  const target = (id: number) => {
    const matches = map.root.getChildrenByLabel('rescue-level-' + id, true);
    assert.equal(matches.length, 1);
    return matches[0];
  };
  const tap = (id: number) => {
    const event = new FederatedPointerEvent(new EventBoundary(map.root));
    Object.assign(event, { button: 0, isPrimary: true, pointerId: 1 });
    target(id).emit('pointerdown', event);
    target(id).emit('pointerup', event);
  };
  return { kit, state, markers, map, opened, target, tap };
}

test('Rescue map rejects locked and hidden levels, then preserves input targets for replay and the next unlock', () => {
  const { state, map, markers, opened, target, tap } = fixture();
  try {
    const first = target(1), second = target(2);
    tap(2);
    assert.deepEqual(opened, []);
    tap(1);
    assert.deepEqual(opened, [1]);
    map.root.visible = false;
    tap(1);
    assert.deepEqual(opened, [1], 'a hidden page cannot launch gameplay');
    map.root.visible = true;
    state.completed = 1;
    state.revision++;
    map.refresh();
    assert.equal(target(1), first, 'retained keyboard and pointer targets survive a redraw');
    assert.equal(target(2), second);
    tap(1); tap(2); tap(3);
    assert.deepEqual(opened, [1, 1, 2]);
  } finally { map.destroy(); markers.dispose(); }
});

test('the expanded map stays within its mobile texture budget', () => {
  const { map, markers } = fixture();
  try {
    const size = map.inspect().cachePixels;
    assert.ok(size.width > 0 && size.width <= 4096);
    assert.ok(size.height > 0 && size.height <= 4096);
    assert.equal(map.inspect().levels.length, rescueLayouts.length);
  } finally { map.destroy(); markers.dispose(); }
});

for (const id of [13, 14, 15, 16, 17, 18, 19]) test(`Mechanic gate ${id} unlocks sequentially and remains reachable for replay`, () => {
  const { state, map, markers, opened, target, tap } = fixture();
  try {
    map.scroll.scrollTo(0);
    const gate = target(id);
    state.completed = id - 2; state.revision++; map.refresh();
    assert.equal(gate.visible, true);
    tap(id);
    assert.deepEqual(opened, []);
    state.completed = id - 1; state.revision++; map.refresh();
    assert.equal(target(id), gate);
    tap(id);
    assert.deepEqual(opened, [id]);
    state.completed = id; state.revision++; map.refresh();
    tap(id);
    assert.deepEqual(opened, [id, id]);
  } finally { map.destroy(); markers.dispose(); }
});

test('map redraws replace badge subscriptions, move attention to the next level, and dispose queued refreshes', async () => {
  const { kit, state, map, markers } = fixture();
  const tab = new Container();
  const badge = registerMarker(markers, rescueMarker, kit, tab, 0, 0);
  try {
    assert.equal(markers.state(rescueMarker).count, 1);
    assert.equal(badge.visible, true);
    for (let completed = 0; completed <= rescueLayouts.length; completed++) {
      state.completed = completed;
      state.revision++;
      map.refresh();
      markers.requestRefresh();
      markers.requestRefresh();
      await Promise.resolve();
      const rows = markers.inspect();
      for (const { id } of rescueLayouts) {
        assert.equal(rows.find(row => row.id === levelMarker(id))!.registrations, 1,
          'each redraw retains exactly one badge subscriber per level');
        assert.equal(markers.state(levelMarker(id)).count, Number(id === completed + 1));
      }
      assert.equal(markers.state(rescueMarker).count, Number(completed < rescueLayouts.length));
      assert.equal(badge.visible, completed < rescueLayouts.length);
    }
    map.destroy();
    tab.destroy({ children: true });
    assert.ok(markers.inspect().every(row => row.registrations === 0));
    markers.requestRefresh();
    markers.dispose();
    await Promise.resolve();
    assert.ok(markers.inspect().every(row => row.registrations === 0));
  } finally {
    if (!map.root.destroyed) map.destroy();
    if (!tab.destroyed) tab.destroy({ children: true });
    markers.dispose();
  }
});

test('scrolling reaches every gate while clipped targets stay above the safe-area navigation and below the heading', () => {
  const { map, markers, target } = fixture();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'getComputedStyle');
  const stage = new Container();
  stage.scale.set(320 / 390);
  stage.addChild(map.root);
  try {
    for (const [top, bottom] of [[0, 0], [20, 20], [44, 34]]) {
      Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: () => ({
        getPropertyValue: (key: string) => key === '--hud-top' ? String(top) : key === '--hud-bottom' ? String(bottom) : '0',
      }) });
      const frame = homeFrame({ clientWidth: 320, clientHeight: 568 } as HTMLElement);
      map.layout(frame);
      const reached = new Set<number>();
      for (let offset = 0; offset <= map.scroll.max + 50; offset += 50) {
        map.scroll.scrollTo(offset);
        for (const { id } of rescueLayouts) {
          if (!target(id).visible) continue;
          reached.add(id);
          const bounds = target(id).getBounds();
          assert.ok(bounds.width >= 44 && bounds.height >= 44 - 1e-6, `level ${id}, insets ${top}/${bottom}`);
          assert.ok(bounds.minY >= (frame.contentTop + map.scroll.root.y) * frame.pixelsPerUnit - 1e-6);
          assert.ok(bounds.maxY <= frame.navigationY * frame.pixelsPerUnit + 1e-6);
        }
      }
      assert.equal(reached.size, rescueLayouts.length);
    }
  } finally {
    if (original) Object.defineProperty(globalThis, 'getComputedStyle', original);
    else Reflect.deleteProperty(globalThis, 'getComputedStyle');
    map.destroy(); markers.dispose(); stage.destroy();
  }
});

test('scrolling reuses the map cache and hidden offscreen hit targets cannot open gameplay', () => {
  const { map, markers, tap, opened } = fixture();
  try {
    map.update(0);
    const builds = map.inspect().cacheBuilds;
    map.scroll.scrollTo(0);
    map.update(.016);
    tap(1);
    assert.deepEqual(opened, []);
    assert.equal(map.inspect().cacheBuilds, builds);
    map.scroll.scrollTo(map.scroll.max + 999);
    assert.equal(map.scroll.offset, map.scroll.max);
    map.update(.016);
    tap(1);
    assert.deepEqual(opened, [1]);
    map.scroll.scrollTo(-100);
    assert.equal(map.scroll.offset, 0);
  } finally { map.destroy(); markers.dispose(); }
});
