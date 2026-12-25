import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite } from 'pixi.js';
import { BalloonOfferButton } from '../../src/ui/BalloonOfferButton';
import type { HudKit } from '../../src/ui/HudKit';
import { HudModal } from '../../src/ui/HudModal';
import { analyticsFixture } from './analyticsFixture';

for (const variant of ['control', 'Hayk', 'combined', 'event'] as const) {
  test(`${variant} balloon stays drawn under stacked dialogs, accepts input after close and expires on time`, t => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    const f = analyticsFixture({ earlyGameEnabled: variant === 'combined',
      haykBalloonTestMode: variant === 'Hayk' ? 'on' : 'off', levelIndex: 2,
      tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
    Object.assign(f.world, { balloonOfferVisible: true });
    const kit = {
      panel: (parent: Container) => parent.addChild(new Sprite()),
      icon: (parent: Container) => parent.addChild(new Sprite()),
      label: (parent: Container) => Object.assign(parent.addChild(new Sprite()), { text: '' }),
      setIcon() {},
    } as unknown as HudKit;
    const button = variant === 'event'
      ? new BalloonOfferButton(f.game, kit, () => undefined, () => {}, 'event-balloon', async () => 'unavailable')
      : BalloonOfferButton.campaign(f.game, kit, () => undefined, () => {});
    const stage = new Container();
    stage.addChild(button.root);
    const dialog = new HudModal(stage.addChild(new Container()), () => {});
    const confirmation = new HudModal(stage.addChild(new Container()), () => {});
    t.after(() => {
      confirmation.destroy(); dialog.destroy(); button.destroy();
      stage.destroy({ children: true }); f.game.destroy();
    });
    f.game.startBalloonOffer();
    button.update(.5);
    const quote = f.game.balloonOfferAmount;
    const target = button.root.getChildByLabel('balloon-offer', true)!;
    const check = (interactive: boolean) => {
      button.update(.5);
      assert.equal(button.root.visible, true);
      assert.equal(button.root.alpha, 1);
      assert.equal(target.eventMode, interactive ? 'static' : 'none');
      assert.equal(f.game.balloonOfferAmount, quote);
    };
    check(true);
    dialog.showModal(false); check(false);
    confirmation.showModal(false); check(false);
    confirmation.close(false); check(false);
    dialog.close(false); check(true);
    dialog.showModal(false);
    now = f.game.balloonOfferUntil + 1;
    button.update(.5);
    assert.equal(button.root.visible, false);
  });
}
