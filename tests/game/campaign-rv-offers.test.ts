import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import { type RewardedAds, timedRvOffer } from '../../src/app/RewardedAds';
import type { RvOffer } from '../../src/analytics/RvFunnel';
import { miniRules } from '../../src/game/offers/MiniOfferPolicy';
import { dailyCashDay, nextDailyCashDay } from '../../src/game/session/CampaignDailyCash';
import { AdBreakDialog } from '../../src/ui/AdBreakDialog';
import { BalloonOfferButton } from '../../src/ui/BalloonOfferButton';
import { DailyCashRow } from '../../src/ui/boxes/DailyCashRow';
import type { HudKit } from '../../src/ui/HudKit';
import { MiniOfferHud } from '../../src/ui/MiniOfferHud';
import { analyticsFixture } from './analyticsFixture';

function art(parent: Container) { return parent.addChild(new Sprite()); }
function button(parent: Container) { return { face: parent.addChild(new Container()), setTitle() {}, press() {} }; }
const kit = { rule: art, panel: art, icon: art, label: (parent: Container) => Object.assign(art(parent), { text: '', style: {} }), setIcon() {}, texture: () => Texture.WHITE, dialogButton: button, finishButton: button } as unknown as HudKit;

function tap(root: Container, id: string) {
  const control = root.getChildByLabel(id, true)!;
  const event = new FederatedPointerEvent(new EventBoundary(root));
  Object.assign(event, { isPrimary: true, button: 0, pointerId: 1, target: control });
  control.emit('pointerdown', event);
  control.emit('pointerup', event);
}

for (const placement of ['mini-offer', 'balloon-offer'] as const) {
  test(`${placement} joins the visible offer, accepted dialog open, and reward request to the same appearance`, t => {
    const { game, world } = analyticsFixture({ levelIndex: 2, tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
    Object.assign(window, { matchMedia: () => ({ matches: true }) });
    const observations: [string, RvOffer][] = [];
    const ads: RewardedAds = { isReady: () => true, show: async () => 'dismissed',
      observe: (action, offer) => { observations.push([action, offer]); } };
    const dialog = new AdBreakDialog(kit, () => {}, () => ads);
    const open = (offer: Parameters<AdBreakDialog['open']>[0], origin?: Container) => dialog.open(offer, {}, origin);
    const stage = new Container();
    const mini = game.inventory.miniOffers;
    let expected: RvOffer, openOffer: () => void, update: (visible: boolean) => void;
    if (placement === 'mini-offer') {
      mini.tick(miniRules.firstWait, true, true);
      const quote = mini.active!.quote;
      expected = { goal: 'mini_offer', type: quote.kind, key: 'mini_offer:' + quote.id };
      assert.deepEqual(timedRvOffer(game, ['mini-offer', quote]), expected);
      const hud = MiniOfferHud.campaign(mini, kit, () => ads, open);
      stage.addChild(hud.root);
      update = visible => { hud.update(.5, visible); };
      openOffer = () => tap(hud.root, 'mini-offer');
      t.after(() => hud.destroy());
    } else {
      Object.assign(world, { balloonOfferVisible: true });
      game.startBalloonOffer();
      expected = { goal: 'balloon_offer', type: game.balloonCurrency, key: 'balloon_offer:' + game.balloonOfferUntil };
      assert.deepEqual(timedRvOffer(game, ['balloon-offer', game.balloonRewardAmount!]), expected);
      const hud = BalloonOfferButton.campaign(game, kit, () => ads, open);
      stage.addChild(hud.root);
      update = visible => hud.update(.5, visible);
      openOffer = () => hud.openOffer(game.balloonOfferUntil);
      t.after(() => hud.destroy());
    }
    stage.addChild(dialog.root);
    t.after(() => { dialog.destroy(); stage.destroy(); game.destroy(); });
    update(false);
    assert.deepEqual(observations, []);
    update(true); update(true);
    assert.deepEqual(observations, [['available', expected]]);
    openOffer(); openOffer();
    assert.equal(dialog.root.visible, true);
    assert.deepEqual(observations, [['available', expected], ['opened', expected]]);
  });
}

test('only the extra daily cash claim has a timed RV appearance, with a fresh identity after reset', t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { game } = analyticsFixture({ levelIndex: 2 });
  Object.assign(window, { matchMedia: () => ({ matches: true }) });
  const seen: [string, RvOffer][] = [];
  const ads: RewardedAds = { isReady: () => true, show: async () => 'dismissed', observe: (a, o) => { seen.push([a, o]); } };
  const stage = new Container(), row = new DailyCashRow(stage, kit, game, () => ads, () => {}, () => {});
  t.after(() => { row.destroy(); stage.destroy({ children: true }); game.destroy(); });
  row.layout(0); row.open();
  const daily = game.inventory.dailyCash;
  for (let i = 0; i < 2; i++) {
    row.visibleIn(0, 500);
    assert.equal(seen.length, i);
    assert.equal(daily.claimFree(), true);
    row.visibleIn(1000, 500);
    assert.equal(seen.length, i);
    row.visibleIn(0, 500); row.visibleIn(0, 500);
    const day = dailyCashDay(now);
    assert.deepEqual(seen[i], ['available', { goal: 'daily_cash', key: 'daily_cash:' + day }]);
    assert.deepEqual(timedRvOffer(game, ['daily-cash', day]), seen[i][1]);
    now = nextDailyCashDay(now);
  }
  assert.equal(timedRvOffer(game, ['income-boost']), undefined);
  assert.equal(timedRvOffer(game, ['away-earnings']), undefined);
  assert.equal(timedRvOffer(game, ['immediate-upgrade', { id: 'test', venue: 1 }]), undefined);
});
