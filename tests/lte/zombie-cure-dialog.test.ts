import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Sprite, Texture, TextureSource, updateRenderGroupTransforms } from 'pixi.js';
import 'pixi.js/events';
import type { Camera } from 'three/webgpu';
import { BigNumber } from '../../src/game-data/BigNumber';
import { setLocale, t as translate } from '../../src/localization';
import { actionText } from '../../src/lte/content/skinText';
import { withLegacyPackageGameplay } from '../../src/lte/eventClass/LegacyPackageGameplay';
import type { PackageAction, PackageGameplay } from '../../src/lte/eventClass/PackageGameplay';
import { strikeOffer } from '../../src/lte/eventClass/godzilla-evacuation/StrikeOffer';
import godzillaSkin from '../../backend/lte/skins/godzilla-evacuation/23/skin.json';
import { inlineTicketPack } from '../../src/game/boxes/TicketPacks';
import type { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { TicketPackStore } from '../../src/platform/billing/TicketPackStore';
import type { HudKit } from '../../src/ui/HudKit';
import { EventDockLayout } from '../../src/ui/lte/eventDockLayout';
import { PackageActionHud } from '../../src/ui/lte/PackageActionHud';

test('a package action defines its tapped world target, illustrated header and live count alongside the ticket offer', async t => {
  Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: true }) }),
    document: new EventTarget(),
  });
  const tickets = new BigNumber();
  let awaiting = 1;
  const action = {
    title: 'Rescue the crew', description: 'Rescue everyone.', icon: [], gemPrice: '19', instance: 3, header: 'event',
    count: { singular: 'Free {count} crew member.', other: 'Free {count} crew members.', value: () => awaiting, color: 0x7145a0, bold: true },
    hitTestScreen: (x: number, y: number, height: number) => x === 0.25 && y === -0.125 && height === 680,
  };
  const redeemed: unknown[][] = [];
  const economy = {
    content: { skin: {} }, packageProgress: {}, packageAction: action,
    model: { wallets: { gems: new BigNumber('19') } }, quotePackageIncome: () => undefined,
    grantPackageAction(...args: unknown[]) { redeemed.push(args); return true; },
  } as unknown as EventEconomy;
  const store = {
    async prices() { return new Map([[inlineTicketPack.productId, '€5.70']]); },
    async buyMessage(pack: typeof inlineTicketPack) { tickets.add(pack.amount); return '{amount} ad tickets added.'; },
  } as unknown as TicketPackStore;
  const sprite = (parent: Container) => parent.addChild(new Sprite());
  const kit = {
    panel: sprite, rule: sprite, art: sprite, texture: () => Texture.WHITE,
    icon(parent: Container, key: string) { return Object.assign(sprite(parent), { label: 'icon:' + key }); },
    label(parent: Container, text: string, _x: number, _y: number, _size: number, color: number, bold = false) {
      return Object.assign(sprite(parent), { text, style: {}, label: text, tint: color, bold, measureWidth: (value: string) => value.length * 8 });
    },
    dialogButton(parent: Container) { return { face: parent.addChild(new Container()), color: 0xffffff, press() {} }; },
  } as unknown as HudKit;
  const banner = new Texture({ source: new TextureSource({ width: 1170, height: 468 }) });
  const hud = new PackageActionHud(kit, economy, 'occ-crew', () => ({
    ticketBalance: tickets, isReady: () => true, show: async () => 'dismissed',
  }), () => assert.fail('unexpected shop navigation'), () => banner, store);
  const stage = new Container({ isRenderGroup: true, eventMode: 'passive' });
  stage.addChild(hud.tile, hud.root);
  t.after(() => { hud.close(); hud.destroy(); stage.destroy(); banner.destroy(true); });
  const boundary = new EventBoundary(stage);
  const dock = new EventDockLayout();
  const update = () => hud.update(0, 680, 0, 0, dock, false);
  const button = (id: string) => stage.getChildByLabel(id, true)!;
  const tap = (id: string) => {
    const target = button(id);
    updateRenderGroupTransforms(stage.renderGroup!);
    const point = target.toGlobal({ x: 15, y: 15 });
    const hit = boundary.hitTest(point.x, point.y);
    assert.ok(hit === target, `tap on ${id} reached ${hit?.label}`);
    for (const type of ['pointerdown', 'pointerup']) {
      const event = new FederatedPointerEvent(boundary);
      Object.assign(event, { type, button: 0, pointerId: 1, isPrimary: true, pointerType: 'touch' });
      event.global.copyFrom(point);
      boundary.mapEvent(event);
    }
  };
  update();
  hud.update(0, 680, 0, 0, dock, true);
  assert.ok(hud.tile.visible);
  assert.equal(hud.fieldActionAt(0.25, -0.125, {} as Camera, 680), undefined);
  update();
  assert.equal(hud.fieldActionAt(0, 0, {} as Camera, 680), undefined);
  hud.fieldActionAt(0.25, -0.125, {} as Camera, 680)?.();
  assert.ok(hud.open);
  await new Promise(resolve => setImmediate(resolve));
  update();
  assert.ok(hud.tile.visible);
  assert.equal(hud.tile.interactiveChildren, false);
  const image = button(action.title).parent!.children.find(child => child instanceof Sprite && child.texture === banner);
  assert.ok(image?.mask);
  const [prefix, digits, suffix] = button('Package action count').children as (Sprite & { text: string; bold: boolean })[];
  assert.deepEqual([prefix.text, digits.text, suffix.text], ['Free', '1', 'crew member.']);
  assert.deepEqual([prefix.tint, digits.tint, suffix.tint], [0x352f2a, action.count.color, 0x352f2a]);
  assert.deepEqual([prefix.bold, digits.bold, suffix.bold], [false, true, false]);
  assert.ok(digits.x > prefix.width && suffix.x > digits.x + digits.width);
  let displayedText = digits.text, writes = 0;
  Object.defineProperty(digits, 'text', {
    get: () => displayedText,
    set(value: string) { displayedText = value; writes++; },
  });
  for (let frame = 0; frame < 120; frame++) update();
  assert.equal(writes, 0);
  awaiting = 12;
  update();
  assert.equal(displayedText, '12');
  assert.equal(suffix.text, 'crew members.');
  assert.equal(writes, 1);
  assert.equal(image.destroyed, false);
  assert.equal(button('gems').accessibleTitle, '19 gems');
  assert.equal(button('watch').accessibleTitle, 'Watch ad');
  assert.match(button('buy-inline-tickets').accessibleTitle!, /55.*€5\.70/);
  const price = button('€5.70');
  assert.ok(price?.visible);
  assert.ok(!price.parent!.getChildByLabel('icon:rewarded-video'));
  assert.ok(!button('icon:ring') && !button('Strike bonus'));
  tap('buy-inline-tickets');
  await new Promise(resolve => setImmediate(resolve));
  update();
  assert.equal(tickets.toIntegerString(), '55');
  const ticketBalance = button('Ticket purchase balance');
  assert.ok(ticketBalance.visible);
  assert.ok(ticketBalance.getChildByLabel('icon:ad-ticket', true));
  assert.ok(ticketBalance.getGlobalPosition().y < button('buy-inline-tickets').getGlobalPosition().y);
  assert.equal(redeemed.length, 0);
  assert.equal(button('watch').accessibleTitle, 'Use 1 ticket');
  tap('close');
  update();
  tap('package-action');
  update();
  tap('gems');
  assert.deepEqual(redeemed, [[undefined, undefined, 3]]);
  assert.equal(hud.open, false);
  assert.equal(banner.destroyed, false);
  update();
  tap('package-action');
  assert.ok(hud.open);
  Object.assign(economy, {
    packageAction: { ...action, instance: 4, hourlyIncome: true, bonusLabel: 'Rescue payout', videoDismissed: 'Watch to rescue the crew.' },
    quotePackageIncome: () => new BigNumber('25'), reservePackageAction: () => true,
  });
  update();
  assert.equal(hud.open, false);
  assert.equal(redeemed.length, 1);

  economy.content.skin.translations = { es: { messages: {
    'Rescue payout': 'Recompensa por el rescate', 'Watch to rescue the crew.': 'Mira el vídeo para rescatar a la tripulación.',
  } } };
  await setLocale('es');
  t.after(() => setLocale('en'));
  update();
  tap('package-action');
  update();
  assert.ok(button('Recompensa por el rescate'.toLocaleUpperCase('es'))); // Figma's bonus caption is uppercase.
  tap('watch');
  await new Promise(resolve => setImmediate(resolve));
  update();
  assert.ok(button('Mira el vídeo para rescatar a la tripulación.'));
  assert.equal(redeemed.length, 1);
});

test('the published Godzilla strike keeps its original translated bonus and video labels', async t => {
  const economy = { content: { skin: godzillaSkin } } as unknown as EventEconomy;
  let offered: PackageAction | undefined;
  const gameplay = { offer(action?: PackageAction) { offered = action; } } as PackageGameplay;
  const legacy = withLegacyPackageGameplay(gameplay, economy);
  legacy.offer(strikeOffer);
  assert.equal(offered?.bonusLabel, 'Strike bonus');
  assert.equal(offered?.videoDismissed, 'Finish the video to call it in.');
  await setLocale('es');
  t.after(() => setLocale('en'));
  assert.equal(actionText(economy.content.skin, offered.bonusLabel), translate('Strike bonus'));
  assert.equal(actionText(economy.content.skin, offered.videoDismissed), translate('Finish the video to call it in.'));
  legacy.offer();
  assert.equal(offered, undefined);
});
