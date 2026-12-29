import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite, Texture } from 'pixi.js';
import { rescueLayout, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import type { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import type { HudKit } from '../../src/ui/HudKit';
import { RescueDelayedDriveHud } from '../../src/ui/minigame/RescueDelayedDriveHud';

class Label extends Container { text = ''; }

function fixture() {
  const labels: Label[] = [];
  const kit = {
    pill: (parent: Container) => parent.addChild(new Sprite(Texture.EMPTY)),
    label: (parent: Container, text: string) => {
      const label = parent.addChild(new Label()); label.text = text; labels.push(label); return label;
    },
  } as unknown as HudKit;
  const layout: RescueLayout = { ...rescueLayout(13), counterRotationPairs: undefined,
    delayedDrives: [{ driver: 0, follower: 1, delay: 2 }] };
  const state = { driver: 0, follower: 1, delay: 2, pendingRadians: 0, pendingTravel: 0,
    pendingPositiveRadians: 0, pendingNegativeRadians: 0, nextSeconds: 0, nextDirection: 0, angularSpeed: 0 };
  const puzzle = { layout, crank: { rating: 1.2 }, delayedDrives: [state],
    wheels: layout.wheels.map(() => ({ angularSpeed: 0 })) } as unknown as RescuePuzzle;
  return { labels, state, puzzle, hud: new RescueDelayedDriveHud(kit) };
}

test('delayed cues retain both committed directions even when net motion is zero', () => {
  const { hud, puzzle, state, labels } = fixture();
  try {
    hud.configure(puzzle); hud.show(true); hud.pose(puzzle);
    const count = labels.length;
    assert.ok(labels.some(label => label.text === 'No queued turns'));
    state.pendingPositiveRadians = state.pendingNegativeRadians = Math.PI / 2;
    state.pendingTravel = Math.PI; state.nextDirection = 1; state.nextSeconds = 1.2;
    hud.pose(puzzle);
    assert.equal(labels.filter(label => label.text === '90°').length, 2);
    assert.ok(labels.some(label => label.text === '↻ Next in 1.2s'));
    hud.pose(puzzle);
    assert.equal(labels.length, count, 'queue updates reuse owned labels');
    state.angularSpeed = -1; state.nextDirection = 1;
    hud.pose(puzzle);
    assert.ok(labels.some(label => label.text === '↺ Turning now'), 'active direction comes from the moving follower');
  } finally { hud.destroy(); }
});

test('delayed cues hide on panels, reset after retry, and leave old layouts unchanged', () => {
  const { hud, puzzle, state, labels } = fixture();
  try {
    hud.configure(puzzle); hud.show(true); hud.pose(puzzle);
    const count = labels.length;
    hud.configure(puzzle);
    assert.equal(labels.length, count, 'same-layout configuration retains the HUD');
    state.pendingTravel = 1; state.pendingPositiveRadians = 1; state.nextDirection = 1; state.nextSeconds = 2;
    hud.pose(puzzle); hud.show(false);
    assert.equal(hud.root.visible, false);
    state.pendingTravel = state.pendingPositiveRadians = state.nextSeconds = state.nextDirection = 0;
    hud.show(true); hud.pose(puzzle);
    assert.ok(labels.some(label => label.text === 'No queued turns'));
    const first = labels[0];
    hud.configure({ ...puzzle, layout: rescueLayout(13) } as RescuePuzzle); hud.show(true);
    assert.equal(hud.root.visible, false);
    assert.equal(first.destroyed, true);
    assert.equal((hud.root.children[0] as Container).children.length, 0);
  } finally { hud.destroy(); }
});
