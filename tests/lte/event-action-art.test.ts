import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite, Texture } from 'pixi.js';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { HudKit } from '../../src/ui/HudKit';
import { EventDockLayout } from '../../src/ui/lte/eventDockLayout';
import { PackageActionHud } from '../../src/ui/lte/PackageActionHud';

/** A kit that records which textures and icons the HUD asks for. */
function recordingKit() {
  const textures: string[] = [];
  const sprite = (parent: Container) => parent.addChild(new Sprite());
  const kit = {
    panel: sprite, rule: sprite, art: sprite,
    texture(alias: string) { textures.push(alias); return Texture.WHITE; },
    icon(parent: Container, key: string, x = 0, y = 0, size = 0) {
      return Object.assign(sprite(parent), { label: 'icon:' + key, size, at: [x, y] });
    },
    setIcon() {},
    label(parent: Container, text: string) {
      return Object.assign(sprite(parent), { text, style: {}, label: text, measureWidth: (value: string) => value.length * 8 });
    },
    dialogButton(parent: Container) { return { face: parent.addChild(new Container()), color: 0xffffff, press() {} }; },
  } as unknown as HudKit;
  return { kit, textures };
}

for (const [eventClass, alias, size, at] of [
  ['godzilla-evacuation', 'event-offer-strike', 42, [25, 21]],
  ['zombie-outbreak', 'event-offer-cure', 34, [25, 23]],
  ['the-great-flood', 'event-offer-pump', 34, [24, 24]],
] as const) {
  test(`${eventClass} shows its offer art on an Offer-2 tile and in the art-less dialog`, () => {
    Object.assign(globalThis, {
      window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: true }) }),
      document: new EventTarget(),
    });
    // A package that still sends its old flat shapes and asks for its packaged art.
    const action = { title: 'Act', description: 'Do it.', icon: [{ color: 0, points: [0, 0, 1, 0, 1, 1] }], gemPrice: '19', useActionArt: true };
    const economy = {
      content: { skin: { eventClass } }, packageProgress: {}, packageAction: action,
      model: { wallets: { gems: new BigNumber('19') } }, quotePackageIncome: () => undefined,
    } as unknown as EventEconomy;
    const { kit, textures } = recordingKit();
    const hud = new PackageActionHud(kit, economy, 'occ-art', () => undefined, () => {}, () => undefined);
    const dock = new EventDockLayout();
    dock.place(844, 0, 34, 0, true, false);
    hud.update(0, 844, 0, 34, dock, false);
    assert.ok(hud.tile.visible);
    assert.deepEqual([hud.tile.x, hud.tile.y], [dock.actionX, dock.actionY]);
    assert.ok(textures.includes('tile-offer-2'), 'the tile uses the Offer-2 background');
    const icon = hud.tile.getChildByLabel('icon:' + alias, true) as Sprite & { size: number; at: number[] } | null;
    assert.ok(icon, 'the tile shows ' + alias);
    assert.equal(icon.size, size);
    assert.deepEqual(icon.at, at);
    // No dialog art is loaded here, so the dialog draws the action's art on a glow, as Zombie's does.
    (hud as unknown as { show(a: unknown): void }).show(action);
    assert.ok(hud.root.getChildByLabel('icon:' + alias, true), 'the dialog shows ' + alias);
    hud.close();
    hud.destroy();
  });
}
