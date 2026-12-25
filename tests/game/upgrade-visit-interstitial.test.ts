import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { GameMarkerManager } from '../../src/game-markers/GameMarkerManager';
import { AdBreakPolicy } from '../../src/platform/ads/AdBreakPolicy';
import type { HudKit } from '../../src/ui/HudKit';
import type { HudEffects } from '../../src/vfx/HudEffects';
import { UpgradeShop } from '../../src/ui/UpgradeShop';
import { analyticsFixture } from './analyticsFixture';

function fixture(earlyGameEnabled = true, onStationOpenedVisitClosed?: (index: number) => void, reducedMotion = true) {
  const f = analyticsFixture({ earlyGameEnabled, levelIndex: 1, crankHintDone: true });
  Object.assign(window, { matchMedia: () => ({ matches: reducedMotion }) });
  Object.assign(globalThis, { Element: class {} });
  Object.assign(f.world, { focusStation() {}, stationScreenPosition: () => ({ x: 0, y: 0 }) });
  f.game.topUpRings(BigNumber.fromSaveString('1e12'));
  const art = (parent: Container, _name: string, x = 0, y = 0, width = 16, height = width) => {
    const sprite = parent.addChild(new Sprite(Texture.WHITE));
    sprite.position.set(x, y); sprite.width = width; sprite.height = height;
    return sprite;
  };
  const kit = { panel: art, icon: art, art, clay: art, texture: () => Texture.WHITE, rule: (p: Container) => art(p, ''), setIcon() {},
    label: (p: Container, text: string, x: number, y: number) => Object.assign(art(p, '', x, y), { text, style: {} }),
  } as unknown as HudKit;
  const stage = new Container({ eventMode: 'passive' });
  const worldInput = stage.addChild(new Container());
  const outside = stage.addChild(new Container());
  const boundary = new EventBoundary(stage);
  const markers = { subscribe: () => () => {} } as unknown as GameMarkerManager;
  const effects: string[] = [];
  const fx = { play(id: string) { effects.push(id); }, stop(id: string) { effects.push('stop:' + id); } };
  const shop = new UpgradeShop({ renderer: { events: { rootBoundary: boundary } }, worldInput } as never,
    f.game, kit, fx as unknown as HudEffects, markers, { layout() {} }, () => {}, () => {}, undefined, onStationOpenedVisitClosed);
  stage.addChild(shop.root);
  shop.setTutorialAccess(true, true, false);
  const update = (dt = 1, venueVisible = true) => shop.update(dt, 844, 1, 0, 0, false, false, venueVisible);
  update();
  const policy = new AdBreakPolicy(f.game.data.adBreaks, () => {}, () => true);
  policy.tick(180, Date.now());
  const choices: string[] = [];
  f.game.onInterstitialTrigger = trigger => {
    assert.equal(shop.open, false, 'ad checks happen only after the card is gone');
    if (policy.trigger(trigger, Date.now()) === 'choice') choices.push(trigger);
  };
  const event = (type: string, target: Container) => Object.assign(new FederatedPointerEvent(boundary),
    { type, target, button: 0, isPrimary: true, pointerId: 1 });
  const visible = (node: Container) => {
    for (let p: Container | null = node; p; p = p.parent) if (!p.visible) return false;
    return true;
  };
  const tap = (id: string) => {
    const node = shop.root.getChildrenByLabel(id, true).find(visible);
    assert.ok(node, id);
    node.emit('pointerdown', event('pointerdown', node));
    node.emit('pointerup', event('pointerup', node));
  };
  const close = (method: string) => {
    if (method === 'x') tap('close');
    else if (method === 'escape') window.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' }));
    else {
      boundary.dispatch.emit('pointerdown', event('pointerdown', outside));
      boundary.dispatch.emit('pointerup', event('pointerup', outside));
    }
  };
  function showDockAgain() {
    shop.setTutorialAccess(false, false, false);
    update();
    shop.setTutorialAccess(true, true, false);
  }
  return { ...f, shop, update, tap, close, choices, effects, showDockAgain, destroy() { shop.destroy(); stage.destroy(); f.game.destroy(); } };
}

test('old saves use the regular entrance and newly unlocked slots celebrate once', t => {
  const f = fixture(true, undefined, false);
  t.after(() => f.destroy());
  assert.ok(f.effects.includes('slot-reveal'));
  assert.ok(!f.effects.includes('slot-unlock'));
  const previous = [...f.game.data.revealedDoorSlots];
  assert.ok(f.game.buyDoor('gear'));
  f.effects.length = 0;
  f.update(1, false);
  assert.ok(!f.effects.includes('slot-unlock'));
  f.update();
  const unlocked = f.game.data.revealedDoorSlots.filter(id => !previous.includes(id));
  assert.ok(unlocked.length > 0);
  assert.equal(f.effects.filter(id => id === 'slot-unlock').length, unlocked.length);
  assert.deepEqual(f.persisted().revealedDoorSlots, f.game.data.revealedDoorSlots);
  f.showDockAgain();
  f.effects.length = 0;
  f.update();
  assert.ok(f.effects.includes('slot-reveal'));
  assert.ok(!f.effects.includes('slot-unlock'));
});

test('covering the door slots stops their reveal and consumes later bursts behind the page', t => {
  const f = fixture(true, undefined, false);
  t.after(() => f.destroy());
  f.showDockAgain();
  f.effects.length = 0;
  f.update(.13);
  assert.deepEqual(f.effects, ['slot-reveal']);
  f.update(1, false);
  f.update();
  assert.deepEqual(f.effects, ['slot-reveal', 'stop:slot-reveal']);
  f.showDockAgain();
  f.effects.length = 0;
  f.update(1, false);
  f.update();
  assert.deepEqual(f.effects, []);
});

for (const kind of ['station', 'door']) {
  for (const method of ['x', 'escape', 'outside']) {
    for (const enabled of [false, true]) {
      test(`earlygame ${enabled ? 'on' : 'off'}: ${kind} purchase followed by ${method} respects its close triggers`, () => {
        const f = fixture(enabled);
        try {
          const open = () => { if (kind === 'station') f.shop.openStation(0, 100); else f.tap('slot-gear'); f.update(); };
          open();
          f.close(method); f.update();
          assert.deepEqual(f.choices, [], 'browsing without a purchase cannot trigger an ad');
          open();
          f.tap(kind === 'station' ? 'station-buy' : 'buy');
          f.close(method);
          assert.deepEqual(f.choices, [], 'closing animation must finish first');
          f.update(); f.update();
          const expected = enabled || method === 'x'
            ? [kind === 'station' ? 'stationUpgradeVisitFinished' : 'doorUpgradeVisitFinished'] : [];
          assert.deepEqual(f.choices, expected);
        } finally { f.destroy(); }
      });
    }
  }
}

test('replacing an upgrade card discards its pending close trigger', () => {
  const f = fixture();
  try {
    f.shop.openStation(0, 100); f.update(); f.tap('station-buy');
    f.close('outside');
    f.shop.openStation(1, 100); f.update();
    f.close('escape'); f.update();
    assert.deepEqual(f.choices, []);
  } finally { f.destroy(); }
});

test('a new station qualifies once after its card closes and after the ad trigger gets priority', () => {
  const events: string[] = [];
  const f = fixture(true, index => events.push('opened-' + index));
  f.game.onInterstitialTrigger = () => events.push('ad');
  try {
    f.shop.openStation(1, 100); f.update();
    f.tap('station-buy'); f.tap('station-buy');
    f.close('outside');
    assert.deepEqual(events, []);
    f.update();
    assert.deepEqual(events, ['ad', 'opened-1']);
    f.shop.openStation(1, 100); f.update(); f.tap('station-buy');
    f.close('x'); f.update();
    assert.deepEqual(events, ['ad', 'opened-1', 'ad']);
  } finally { f.destroy(); }
});
