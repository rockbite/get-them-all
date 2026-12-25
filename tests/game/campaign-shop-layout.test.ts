import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Rectangle, Sprite } from 'pixi.js';
import 'pixi.js/events';
import { BigNumber } from '../../src/game-data/BigNumber';
import { campaignBoxes } from '../../src/game/boxes/BoxOffers';
import { gemPacks } from '../../src/game/boxes/GemPacks';
import { shopTicketPacks } from '../../src/game/boxes/TicketPacks';
import type { GameSession } from '../../src/game/GameSession';
import { cashPackIds } from '../../src/game/managers/ManagerEconomy';
import { ringOffers } from '../../src/game/session/CampaignRingShop';
import { TicketPackStore } from '../../src/platform/billing/TicketPackStore';
import { adBreakOfferRowHeight } from '../../src/ui/boxes/AdBreakOfferRow';
import { BoxShopPage } from '../../src/ui/boxes/BoxShopPage';
import type { HudKit } from '../../src/ui/HudKit';
import { RingFlyout } from '../../src/ui/RingFlyout';
import type { TopBar } from '../../src/ui/TopBar';

function shopFixture(withTickets = true) {
  Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: true }) }),
    document: new EventTarget(), Element: class {},
  });
  const sprite = (parent: Container) => parent.addChild(new Sprite());
  const kit = {
    panel: sprite, icon: sprite, rule: sprite, pill: sprite, clay: sprite, art: sprite, setIcon() {},
    label: (parent: Container) => Object.assign(sprite(parent), { style: {}, text: '' }),
    dialogButton: (parent: Container) => ({ face: parent.addChild(new Container()), press() {} }),
    finishButton: (parent: Container) => ({ face: parent.addChild(new Container()), setTitle() {}, press() {} }),
  } as unknown as HudKit;
  const state = { unlocked: true, owned: false, openedFrom: undefined as Container | undefined,
    impressions: 0, selected: '' };
  const game = {
    get managerShopSectionsUnlocked() { return state.unlocked; },
    ringShop: { remaining: () => 0, instantRings() {} }, upgradeRevision: 0,
    data: { cash: BigNumber.ZERO, gems: BigNumber.ZERO },
    inventory: { dailyCash: { step: () => 'free', recordShown() { state.impressions++; return true; } } },
  } as unknown as GameSession;
  const starter = new Container();
  const page = new BoxShopPage(kit, { attachToPage: () => () => {} } as unknown as TopBar,
    game, { cash: new RingFlyout(kit, new Sprite(), 'cash'), gems: new RingFlyout(kit, new Sprite(), 'gems'),
      rings: new RingFlyout(kit, new Sprite()) }, id => { state.selected = id; }, undefined, {
      tickets: withTickets ? new TicketPackStore(null) : undefined,
      pass: { visible: () => !state.owned, open(source) { state.openedFrom = source; } },
    }, starter);
  const target = (id: string) => {
    const nodes = page.root.getChildrenByLabel(id, true);
    assert.equal(nodes.length, 1, id);
    return nodes[0];
  };
  const sections = [
    ...[...ringOffers, ...campaignBoxes, 'daily-cash', ...cashPackIds].map(id => 'shop-' + id),
    ...[...shopTicketPacks, ...gemPacks].map(pack => pack.productId),
  ];
  const tap = (target: Container) => {
    const event = new FederatedPointerEvent(new EventBoundary(page.root));
    Object.assign(event, { button: 0, isPrimary: true, pointerId: 1 });
    target.emit('pointerdown', event);
    target.emit('pointerup', event);
  };
  const visible = (target: Container) => {
    for (let node: Container | null = target; node; node = node.parent) {
      if (!node.visible) return false;
    }
    return true;
  };
  const positions = () => sections.map(id => target(id).getGlobalPosition().y);
  const destroy = () => { page.destroy(); page.root.destroy({ children: true }); };
  return { page, starter, state, target, tap, visible, positions, destroy };
}

test('the campaign ad-break offer follows the top offers and collapses when owned', () => {
  const { page, starter, state, target, tap, visible, positions, destroy } = shopFixture();
  try {
    page.open();
    for (const height of [568, 932]) {
      for (const showStarter of [false, true]) {
        state.owned = false;
        starter.visible = showStarter;
        page.update(0, height, 1, 0, 0);
        const pass = target('shop-remove-ad-breaks'), profit = target('permanent-profit');
        const area = pass.hitArea as Rectangle;
        assert.equal(pass.getGlobalPosition().x, profit.getGlobalPosition().x);
        assert.equal(area.width, (profit.hitArea as Rectangle).width);
        const previous = showStarter ? starter : profit;
        const previousBottom = previous.getGlobalPosition().y + (showStarter ? 90 : (profit.hitArea as Rectangle).height);
        const passTop = pass.getGlobalPosition().y;
        assert.ok(passTop >= previousBottom && passTop + area.height <= height - 62);
        assert.equal(visible(pass), true);
        tap(pass);
        assert.ok(state.openedFrom === pass, "tap opens the existing offer");
        const before = positions();
        assert.ok(passTop + area.height < before[0]);
        assert.deepEqual(before, before.toSorted((a, b) => a - b));
        state.owned = true;
        page.update(0, height, 1, 0, 0);
        assert.equal(visible(pass), false);
        state.openedFrom = undefined;
        tap(pass);
        assert.equal(state.openedFrom, undefined);
        assert.deepEqual(positions(), before.map(y => y - adBreakOfferRowHeight));
      }
    }
  } finally {
    destroy();
  }
});

for (const withTickets of [false, true]) {
  test(`locked manager sections collapse without input, impressions or manager offer scrolling (tickets: ${withTickets})`, () => {
    const { page, state, target, tap, visible, destroy } = shopFixture(withTickets);
    const update = () => page.update(0, 568, 1, 0, 0);
    const firstCash = () => target('shop-' + cashPackIds[0]).getGlobalPosition().y;
    const firstRing = () => target('shop-' + ringOffers[0]).getGlobalPosition().y;
    const firstGem = () => target(gemPacks[0].productId).getGlobalPosition().y;
    try {
      state.unlocked = false;
      page.open('daily');
      update();
      const top = firstRing(), collapsedGem = firstGem();
      for (const id of cashPackIds) {
        assert.equal(visible(target('shop-' + id)), false);
        tap(target('shop-' + id));
      }
      assert.equal(state.selected, '', 'hidden manager cash packs cannot be tapped');
      assert.equal(visible(target('shop-small')), false);
      assert.equal(visible(target('shop-big')), false);
      assert.equal(visible(target('Daily cash')), false);
      assert.equal(state.impressions, 0);
      tap(target('shop-small'));
      assert.equal(state.selected, '', 'hidden boxes cannot be tapped');
      page.open('offers');
      update();
      assert.equal(firstRing(), top, 'a locked daily link opens the top of the shop');
      page.open('cash');
      update();
      assert.equal(firstRing(), top, 'a locked cash link opens the top of the shop');
      page.open('rings');
      update();
      assert.ok(firstRing() >= 100 && firstRing() + 141 <= 506, 'ring links follow the collapsed layout');
      page.open('gems');
      update();
      assert.ok(firstGem() >= 100 && firstGem() + 142 <= 506, 'gem links follow the collapsed layout');
      assert.equal(state.impressions, 0, 'scrolling past the hidden row records no impression');

      page.open('offers');
      update();
      state.unlocked = true;
      update();
      for (const id of cashPackIds) assert.equal(visible(target('shop-' + id)), true);
      assert.equal(visible(target('shop-small')), true);
      assert.equal(visible(target('shop-big')), true);
      assert.equal(visible(target('shop-daily-cash')), true);
      assert.equal(firstRing(), top, 'rings stay at the top when manager sections unlock');
      const daily = target('shop-daily-cash');
      assert.ok(firstCash() > daily.getGlobalPosition().y + (daily.hitArea as Rectangle).height,
        'manager cash appears below daily cash');
      const expandedGem = firstGem();
      assert.ok(expandedGem > collapsedGem, 'currency packs move down to make room');
      page.open('daily');
      update();
      assert.ok(firstRing() < top, 'the unlocked daily link scrolls to the sections');
      assert.equal(state.impressions, 1);
      tap(target('shop-small'));
      assert.equal(state.selected, 'small');
      page.open('cash');
      update();
      assert.ok(firstCash() >= 100 && firstCash() + 141 <= 506, 'cash links reach the unlocked section');
      tap(target('shop-' + cashPackIds[0]));
      assert.equal(state.selected, cashPackIds[0]);
      page.open('offers');
      update();
      target('shop-' + cashPackIds[0]).emit('hudfocus');
      assert.ok(firstCash() >= 100 && firstCash() + 141 <= 506, 'keyboard focus reveals the relocated cash packs');

      page.open('offers');
      update();
      state.unlocked = false;
      update();
      assert.equal(visible(target('shop-daily-cash')), false);
      for (const id of cashPackIds) assert.equal(visible(target('shop-' + id)), false);
      assert.equal(firstRing(), top, 'relocking keeps rings at the top');
      assert.equal(firstGem(), collapsedGem, 'relocking removes the section space again');
    } finally {
      destroy();
    }
  });
}
