import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import { eventAdPlacements, type RewardedAds, type RewardRequest, eventRvOffer } from '../../src/app/RewardedAds';
import type { RvOffer } from '../../src/analytics/RvFunnel';
import { miniRules } from '../../src/game/offers/MiniOfferPolicy';
import { EventMiniOffers } from '../../src/lte/economy/EventMiniOffers';
import type { VideoOffer } from '../../src/ui/AdBreakDialog';
import type { HudKit } from '../../src/ui/HudKit';
import { hudNavigation } from '../../src/ui/HudModal';
import { MiniOfferHud } from '../../src/ui/MiniOfferHud';

test('timed event offers keep their identity across restore and distinguish successive appearances', () => {
  const quote = { id: 'offer-1', kind: 'superDoor', seconds: 120 } as const;
  const request: RewardRequest = ['event-mini-offer', 'occ-a', quote];
  const offer = eventRvOffer(request);
  assert.deepEqual(offer, { goal: 'event_mini_offer', type: 'superDoor', key: 'occ-a:offer-1' });
  assert.deepEqual(eventRvOffer(structuredClone(request)), offer);
  assert.notEqual(eventRvOffer(['event-mini-offer', 'occ-a', { ...quote, id: 'offer-2' }]).key, offer.key);

  const balloon = eventRvOffer(['event-balloon', 'occ-a', 30000]);
  assert.deepEqual(balloon, { goal: 'event_balloon', key: 'occ-a:30000' });
  assert.notEqual(eventRvOffer(['event-balloon', 'occ-b', 30000]).key, balloon.key);
  assert.notEqual(eventRvOffer(['event-balloon', 'occ-a', 60000]).key, balloon.key);
});

test('event requests that wait for player action have no timed offer identity', () => {
  const requests: RewardRequest[] = [
    ['event-income-boost', 'occ-a'],
    ['event-blue-cash', 'occ-a'],
    ['event-away-earnings', 'occ-a', { reportId: 'away', rings: '1e2' }],
    ['event-package-action', 'occ-a', { skinHash: 'package', instance: 2 }, 'allow-ticket'],
  ];
  assert.deepEqual(new Set([...requests.map(r => r[0]), 'event-balloon', 'event-mini-offer']), new Set(eventAdPlacements));
  for (const request of requests) assert.equal(eventRvOffer(request), undefined);
});

test('an ignored LTE mini offer expires; opening and paying for the next one use its own appearance', async t => {
  Object.assign(globalThis, { document: new EventTarget(), window: Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: true }),
  }) });
  const offers = new EventMiniOffers(Date.now);
  offers.campaignUnlocked = true;
  const seen: { action: string; offer: RvOffer }[] = [];
  const ads: RewardedAds = {
    isReady: () => true,
    observe: (action, offer) => { seen.push({ action, offer }); },
    async show(...request) { seen.push({ action: 'paid', offer: eventRvOffer(request)! }); return 'granted'; },
  };
  const kit = {
    panel: (parent: Container) => parent.addChild(new Sprite()), setIcon() {}, texture: () => Texture.WHITE,
    icon: (parent: Container) => parent.addChild(new Sprite()),
    label: (parent: Container) => Object.assign(parent.addChild(new Sprite()), { text: '', style: {} }),
  } as unknown as HudKit;
  let dialog!: VideoOffer;
  const hud = new MiniOfferHud(offers, kit, () => ads, offer => { dialog = offer; offer.onOpened?.(); },
    'event-mini-offer', async (provider, quote) => {
      await provider.show('event-mini-offer', 'occ-a', quote);
      return 'granted';
    }, quote => eventRvOffer(['event-mini-offer', 'occ-a', quote]));
  t.after(() => hud.destroy());
  hud.update(miniRules.firstWait, false);
  assert.equal(seen.length, 0);
  hud.update(miniRules.firstWait, true);
  const first = seen[0].offer;
  hud.update(miniRules.visibleSeconds, true);
  assert.equal(offers.active, undefined);
  hud.update(miniRules.repeatLock, true);
  assert.deepEqual(seen.map(entry => entry.action), ['available', 'available']);
  assert.ok(hudNavigation.tab(false));
  hudNavigation.focus!.release(true);
  await dialog.watch();
  assert.deepEqual(seen.map(entry => entry.action), ['available', 'available', 'opened', 'paid']);
  assert.notEqual(first.key, seen[1].offer.key);
  assert.deepEqual(seen[1].offer, seen[2].offer);
  assert.deepEqual(seen[1].offer, seen[3].offer);
});
