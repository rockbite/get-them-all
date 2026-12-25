import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite, Texture } from 'pixi.js';
import type { HudKit } from '../../src/ui/HudKit';
import { StoredBoostHud } from '../../src/ui/StoredBoostHud';
import { analyticsFixture } from './analyticsFixture';

test('the Boosts button follows stored charges even while a purchased boost is active', t => {
  const { game } = analyticsFixture({ levelIndex: 2, gems: '1e2' }, false);
  Object.assign(window, { matchMedia: () => ({ matches: true }) });
  const sprite = (parent: Container) => parent.addChild(new Sprite());
  const kit = { panel: sprite, icon: sprite, rule: sprite, label: (parent: Container) => Object.assign(sprite(parent), { text: '', style: {} }), texture: () => Texture.WHITE } as unknown as HudKit;
  const hud = new StoredBoostHud(game, kit);
  t.after(() => { hud.destroy(); game.destroy(); });
  function check(visible: boolean) {
    hud.update(1 / 60, 760, 0, 0);
    assert.equal(hud.entry.visible, visible);
  }
  check(false);
  assert.ok(game.ringShop.buy('doubleIncome'));
  check(false);
  game.inventory.grantConsumable('event-award', { kind: 'consumable', id: 'superDoor', delivery: 'store', count: 2 });
  check(true);
  assert.ok(game.inventory.useConsumable('superDoor'));
  check(true);
  assert.ok(game.inventory.useConsumable('superDoor'));
  check(false);
});
