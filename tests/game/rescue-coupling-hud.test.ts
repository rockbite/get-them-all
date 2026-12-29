import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite, Texture } from 'pixi.js';
import { rescueLayout } from '../../src/game/minigame/RescueLayout';
import type { HudKit } from '../../src/ui/HudKit';
import { RescueCouplingHud } from '../../src/ui/minigame/RescueCouplingHud';

test('coupling cues are retained for an attempt and never leak into ordinary puzzles or panels', () => {
  const sprite = (parent: Container) => parent.addChild(new Sprite(Texture.EMPTY));
  const kit = { pill: sprite, label: sprite } as unknown as HudKit;
  const hud = new RescueCouplingHud(kit);
  try {
    hud.configure(rescueLayout(1)); hud.show(true);
    assert.equal(hud.root.visible, false, 'ordinary puzzles keep their original presentation');
    const coupled = rescueLayout(13);
    hud.configure(coupled); hud.show(true);
    assert.equal(hud.root.visible, true);
    const badges = hud.root.children[0] as Container;
    const firstBadge = badges.children[0];
    assert.ok(firstBadge);
    assert.equal(hud.root.eventMode, 'none', 'badges cannot intercept wheel dragging');
    hud.configure(coupled);
    assert.equal(badges.children[0], firstBadge, 'same-board retries retain their owned display objects');
    hud.show(false);
    assert.equal(hud.root.visible, false, 'exit and result panels hide the cues');
    hud.show(true);
    assert.equal(hud.root.visible, true);
    hud.configure(rescueLayout(12)); hud.show(true);
    assert.equal(hud.root.visible, false);
    assert.equal(firstBadge.destroyed, true, 'reopening an ordinary board releases the previous badges');
    assert.equal(badges.children.length, 0);
  } finally { hud.destroy(); }
});
