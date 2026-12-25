import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import { StoreReviewService } from '../../src/platform/store-review/StoreReviewService';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { RateUsDialog } from '../../src/ui/RateUsDialog';
import type { HudKit } from '../../src/ui/HudKit';
import { analyticsFixture } from './analyticsFixture';

const day = 86_400_000;

test('only the second station at four campaign stops can spend a prompt', () => {
  for (let city = 1; city <= 5; city++) {
    for (let venue = 1; venue <= 7; venue++) {
      const prompts = new StoreReviewService({}, () => {});
      assert.equal(prompts.take(city, venue, 0), false);
      assert.equal(prompts.take(city, venue, 2), false);
      assert.equal(prompts.take(city, venue, 1), ['1/3', '1/5', '2/3', '4/5'].includes(city + '/' + venue));
    }
  }
});

test('closing starts a full day of cooldown and three appearances exhaust the campaign save', () => {
  const f = analyticsFixture();
  const prompts = () => new StoreReviewService(f.game.data, f.game.flush);
  assert.equal(prompts().take(1, 3, 1, day), true);
  assert.equal(prompts().finish(false, day + 500), true);
  f.reload();
  assert.equal(prompts().take(1, 5, 1, 2 * day + 499), false);
  assert.equal(prompts().take(1, 5, 1, 2 * day + 500), true);
  // Closing the app with the second prompt visible still spends that appearance.
  f.reload();
  assert.equal(prompts().take(2, 3, 1, 3 * day + 500), true);
  assert.equal(prompts().take(4, 5, 1, 5 * day), false);
  assert.equal(f.persisted().rateUs.shows, 3);
});

test('the Pixi confirmation uses the selected rating and config, and saves before handing off', () => {
  for (const allToStore of [false, true]) {
    remoteConfig.activate({ entries: [{ key: 'rate_us_all_ratings_to_store', kind: 'flag', value: allToStore, test: 0, groups: [] }] }, 'test');
    for (const rating of [1, 2, 3, 4, 5]) {
      const f = analyticsFixture();
      const prompts = new StoreReviewService(f.game.data, f.game.flush);
      Object.assign(window, { matchMedia: () => ({ matches: true }) });
      const art = (parent: Container) => parent.addChild(new Sprite(Texture.WHITE));
      const kit = { panel: art, icon: art, rule: art, label: art, dialogPanel: art, art, clay: art,
        dialogButton: (parent: Container) => ({ face: parent.addChild(new Container()), press() {} }) } as unknown as HudKit;
      const calls: string[] = [];
      let now = day;
      const dialog = new RateUsDialog(kit, confirmed => prompts.finish(confirmed, now), route => {
        assert.equal(f.persisted().rateUs.confirmed, true);
        calls.push(route);
      });
      const boundary = new EventBoundary(dialog.root);
      const button = (id: string) => dialog.root.getChildByLabel(id, true)!;
      const tap = (id: string) => {
        const target = button(id);
        for (const type of ['pointerdown', 'pointerup'])
          target.emit(type, Object.assign(new FederatedPointerEvent(boundary), { target, type, button: 0, isPrimary: true, pointerId: 1 }));
      };
      try {
        assert.equal(prompts.take(1, 3, 1, now), true);
        dialog.show(); tap('leave-review'); tap('star-5'); tap('close');
        assert.deepEqual(calls, []);
        assert.equal(f.persisted().rateUs.confirmed, false);
        now += day;
        assert.equal(prompts.take(1, 5, 1, now), true);
        dialog.show(); tap('star-' + rating);
        const store = allToStore || rating === 5;
        assert.equal(button('leave-review').accessibleTitle, store ? 'Leave a review' : 'Contact support');
        tap('leave-review'); tap('leave-review');
        assert.deepEqual(calls, [store ? 'store' : 'support']);
        f.reload();
        assert.equal(new StoreReviewService(f.game.data, f.game.flush).take(4, 5, 1, now + 30 * day), false);
      } finally { dialog.destroy(); }
    }
  }
  remoteConfig.activate({ entries: [] }, 'test');
});
