import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Sprite, Texture, updateRenderGroupTransforms } from 'pixi.js';
import 'pixi.js/events';
import { timedRvOffer } from '../../src/app/RewardedAds';
import type { RvOffer } from '../../src/analytics/RvFunnel';
import { SupplyRunHud } from '../../src/ui/offers/SupplyRunHud';
import { supplyRunProducts } from '../../src/platform/billing/GemPackStore';
import { SupplyRunStore } from '../../src/platform/billing/SupplyRunStore';
import type { HudKit } from '../../src/ui/HudKit';
import type { BoxRevealHud } from '../../src/ui/boxes/BoxRevealHud';
import { analyticsFixture } from './analyticsFixture';

test('free and single-ad claims fly to the wallet and move the next card into place', async t => {
  const start = Date.UTC(2026, 11, 7);
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const f = analyticsFixture({ levelIndex: 4, managers: { 'rail-conductor': {level: 1, cards: 0} } });
  const media = { matches: true };
  Object.assign(window, { matchMedia: () => media });
  t.mock.method(Math, 'random', () => .5);
  const art = (parent: Container) => parent.addChild(new Container());
  const kit = { dialogPanel: art, art, clay: art, texture: () => Texture.WHITE,
    panel: (parent: Container, alias: string, x: number, y: number, width: number, height: number) => {
      const panel = parent.addChild(new Sprite({ label: alias }));
      panel.position.set(x, y);
      panel.setSize(width, height);
      return panel;
    },
    rule: (parent: Container, x: number, y: number, width: number, height: number) => {
      const rule = parent.addChild(new Sprite({ label: 'rule' }));
      rule.position.set(x, y);
      rule.setSize(width, height);
      return rule;
    },
    icon: (parent: Container, alias: string, x: number, y: number, size: number) => {
      const icon = parent.addChild(new Sprite({ label: alias, anchor: .5 }));
      icon.width = icon.height = size;
      icon.position.set(x, y);
      return icon;
    },
    label: (parent: Container, text: string, x: number, y: number) => {
      const label = Object.assign(parent.addChild(new Sprite()), { text, style: {} });
      Object.defineProperty(label, 'width', { get: () => label.text.length * 8 });
      label.position.set(x, y);
      return label;
    },
    dialogButton: (parent: Container) => ({ face: art(parent), color: 0, press() {} }),
    setIcon() {},
  } as unknown as HudKit;
  const offer = f.game.inventory.supplyRun;
  const targets = { gems: new Container(), cash: new Container() };
  targets.gems.position.set(240, 34);
  targets.cash.position.set(132, 34);
  const openings: Parameters<BoxRevealHud['openContents']>[] = [];
  const boxes = {
    active: false,
    openContents(...args: Parameters<BoxRevealHud['openContents']>) {
      assert(!this.active);
      this.active = true;
      openings.push(args);
    },
    finish() {
      this.active = false;
      openings.at(-1)![2]();
    },
  };
  let adReady = true;
  const seen: [string, RvOffer][] = [];
  const requests: (RvOffer | undefined)[] = [];
  const hud = new SupplyRunHud(kit, offer, new SupplyRunStore(null, offer),
    () => ({ isReady: () => adReady, observe: (action, item) => { seen.push([action, item]); },
      show: async (...request) => { requests.push(timedRvOffer(f.game, request)); return 'rewarded'; } }), targets, boxes);
  const stage = new Container({ isRenderGroup: true, eventMode: 'passive' });
  stage.addChild(...Object.values(targets), hud.entry, hud.root);
  const boundary = new EventBoundary(stage);
  function update(dt = 1 / 60) {
    hud.update(dt, 760, 1, 0, 0, !hud.open);
    updateRenderGroupTransforms(stage.renderGroup!);
  }
  function tap(id: string) {
    const control = stage.getChildByLabel(id, true)!;
    const bounds = control.getBounds();
    for (const type of ['pointerdown','pointerup']) {
      const event = new FederatedPointerEvent(boundary);
      Object.assign(event, { type, pointerId: 1, button: 0, isPrimary: true, pointerType: 'touch' });
      event.global.set(bounds.minX + bounds.width / 2, bounds.minY + bounds.height / 2);
      boundary.mapEvent(event);
    }
  }
  try {
    update();
    const box = hud.entry.getChildByLabel('Supply box', true)!;
    // The tile's top-right widget slot holds the "!" alert; the slot shows and hides as a whole.
    const marker = hud.entry.getChildByLabel('upgrade-marker', true)!.parent!;
    assert(marker.visible);
    // HUD tile "Special Delivery": the box art fills the 48-unit tile and the countdown hangs in the status pill below.
    const status = hud.entry.getChildByLabel('status-dark', true)!.parent!;
    assert(status.children.some(child => 'text' in child && child.text === '4d 0h'));
    assert.deepEqual([box.x, box.y], [24, 24]);
    assert.equal(status.y, 41);
    assert(hud.entry.y + status.y + 14 <= hud.bottom);
    assert.equal(hud.entry.getChildByLabel('supply-run', true)?.accessibleTitle, 'Special Delivery');
    tap('supply-run');
    update();
    assert(hud.open);
    assert.deepEqual(seen, [], 'the free step has no RV opportunity');
    assert(marker.visible);
    const clockIcon = hud.root.getChildByLabel('clock', true)!;
    const tab = clockIcon.parent!, header = tab.parent!;
    assert.equal(header.getChildByLabel('Supply box'), null);
    assert(!header.children.some(child => 'text' in child && child.text === '1 / 12'));
    const countdown = tab.children.find(child => 'text' in child && child.text === '4d 0h');
    assert(countdown && 'text' in countdown);
    const centered = () => assert.equal(tab.x + (clockIcon.x + countdown.x + countdown.width) / 2, 360 / 2);
    centered();
    t.mock.timers.setTime(start + 1000);
    update();
    assert.equal(countdown.text, '3d 23h');
    centered();
    const card = (id: string) => stage.getChildByLabel('supply-card-' + id, true)!;
    function assertMarkedCard(id?: string) {
      const marks = hud.root.getChildrenByLabel('upgrade-marker', true);
      assert.equal(marks.length, id ? 1 : 0);
      if (id) {
        const face = marks[0].parent!;
        assert.equal(face.parent, card(id));
        const action = card(id).getChildByLabel('supply-run-action', true)!;
        assert(face.children.some(child => 'text' in child && child.text === action.accessibleTitle));
        const point = action.toLocal(marks[0].getGlobalPosition());
        assert(action.hitArea!.contains(point.x, point.y));
      }
    }
    assertMarkedCard('departure');
    for (const [id, reward] of [['gem_pouch', '150 gems'], ['night_shift', '50 gems'], ['gem_case', '300 gems'], ['return_trip', '700 cash'], ['last_delivery', 'Big box']]) {
      assert(card(id).children.some(child => 'text' in child && child.text === reward));
    }
    const first = card('departure'), second = card('crew_pay');
    const well = header.getChildByLabel('Supply Run well')!.getLocalBounds();
    const tabBounds = tab.getChildByLabel('Supply Run countdown pill')!.getLocalBounds();
    assert.equal(tab.y, well.minY + 8);
    assert(tabBounds.width > well.width * .3 && tabBounds.width < well.width * .4);
    assert.equal(clockIcon.y, tabBounds.height / 2);
    const gap = tab.toLocal(first.getGlobalPosition()).y - tabBounds.height;
    assert(gap >= 0 && gap <= 10);
    const third = card('packing_bonus'), fourth = card('gem_pouch');
    const firstX = first.x;
    assert(first.x < second.x && first.y === second.y);
    assert(third.x === second.x && third.y > second.y);
    assert(fourth.x === first.x && fourth.y === third.y);
    assert.equal(card('gem_pouch').getChildByLabel('supply-run-action', true), null);
    media.matches = false;
    const startX = second.x, startY = third.y;
    const source = first.getChildByLabel('gem')!.getGlobalPosition();
    tap('supply-run-action');
    update(0);
    update(0);
    assert.equal(first.getChildrenByLabel('check').length, 1);
    assertMarkedCard();
    update(.033); // First gem launches at .0325s with the deterministic scatter.
    assert.equal(stage.getChildByLabel('supply-run-continue', true), null);
    assert.equal(offer.state!.index, 1);
    assert.equal(marker.visible, false);
    assert.equal(offer.state!.notices.length, 0);
    const flightLayer = stage.getChildByLabel('Supply Run flyouts', true)!;
    const gem = flightLayer.getChildByLabel('gem')!;
    assert(gem.visible);
    assert(Math.abs(gem.x - source.x) < 1 && Math.abs(gem.y - source.y) < 1);
    update(.24);
    assert(first.alpha < 1);
    assert(second.x > firstX && second.x < startX);
    assert(third.y > second.y && third.y < startY);
    tap('supply-run-action');
    assert.equal(offer.state!.index, 1);
    update(.25);
    assert.equal(stage.getChildByLabel('supply-card-departure', true), null);
    assert.equal(card('crew_pay').x, firstX);
    assert.equal(stage.getChildByLabel('supply-run-action', true)?.accessibleTitle, 'Watch 0/1');
    assertMarkedCard('crew_pay');
    const crewPay = { goal: 'sandwich_offer', type: 'crew_pay', key: 'sandwich_offer:' + start + ':crew_pay:0' };
    assert.deepEqual(seen, [['available', crewPay]], 'a new ad step reached in the open panel has no opened stage');
    adReady = false;
    update();
    assertMarkedCard();
    adReady = true;
    update();
    assertMarkedCard('crew_pay');
    assert.equal(marker.visible, false);
    assert.equal(flightLayer.getChildByLabel('cash'), null);
    assert.equal(card('crew_pay').x, firstX);
    update(1.15);
    update(.15);
    const landed = flightLayer.getChildByLabel('supply-arrival-gems')!;
    assert(landed.visible);
    assert.equal(landed.x, targets.gems.x);
    targets.gems.x += 12;
    update();
    assert.equal(landed.x, targets.gems.x);
    media.matches = true;
    tap('close'); update();
    tap('supply-run'); update();
    assert.deepEqual(seen, [['available', crewPay], ['opened', crewPay]]);
    tap('supply-run-action');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, [crewPay]);
    update();
    assert.equal(card('packing_bonus').x, firstX);
    assert(marker.visible);
    assertMarkedCard('packing_bonus');
    assert.equal(offer.state!.notices.length, 0);
    const cash = flightLayer.getChildByLabel('supply-arrival-cash')!;
    assert(cash.visible);
    assert.equal(cash.x, targets.cash.x);
    assert.equal(flightLayer.getChildByLabel('cash'), null);
    tap('supply-run-action'); // Free step before checkout.
    update();
    const pack = supplyRunProducts(f.game)[0];
    assert.equal(marker.visible, false);
    const target = { start, step: 'gem_pouch', watched: 0 };
    assertMarkedCard();
    const context = offer.reserve(target, pack.productId, 'test-player');
    assert.equal(card('gem_pouch').x, firstX);
    const gemsBefore = flightLayer.getChildrenByLabel('supply-arrival-gems').length;
    await pack.grant('verified', true, context);
    update();
    assertMarkedCard('first_delivery');
    assert.equal(flightLayer.getChildrenByLabel('supply-arrival-gems').length, gemsBefore + 1);
    tap('supply-run-action');
    update();
    assert.equal(openings[0][0], 'small');
    assert.deepEqual(openings[0][1].cards, f.persisted().supplyRun.notices[0].cards);
    assert(openings[0][1].cards.length > 0);
    update();
    assert.equal(openings.length, 1);
    boxes.finish();
    update();
    assert.equal(offer.state!.notices.length, 0);
    assertMarkedCard('overtime');
    for (const id of ['overtime', 'crew_bonus', 'night_shift', 'morning_delivery']) {
      assert.equal(offer.availableStep(start)?.id, id);
      tap('supply-run-action');
      await new Promise(resolve => setImmediate(resolve));
      update();
    }
    const bigPack = supplyRunProducts(f.game)[1];
    const secondOrder = offer.reserve({ start, step: 'gem_case', watched: 0 }, bigPack.productId, 'test-player');
    await bigPack.grant('verified-big', true, secondOrder);
    update();
    tap('supply-run-action'); // Return trip cash.
    update();
    tap('supply-run-action'); // Final big box.
    update();
    assert.equal(openings[1][0], 'big');
    assert.equal(openings[1][1].cards.length, 6);
    assert.deepEqual(openings[1][1].cards, f.persisted().supplyRun.notices[0].cards);
    assert.equal(hud.entry.visible, false);
    update();
    boxes.finish();
    update();
    assert.equal(openings.length, 2);
    assert.equal(offer.state!.notices.length, 0);
    t.mock.timers.setTime(offer.state!.endsAt);
    update();
    assert.equal(hud.entry.visible, false);
    assert.equal(marker.visible, false);
    assert.equal(hud.open, false);
  } finally {
    hud.destroy(); stage.destroy(); f.game.destroy();
  }
});
